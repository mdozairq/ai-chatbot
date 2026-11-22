import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import axios, { type AxiosError } from 'axios';
import { APP_CONFIG } from '../config/config.module.js';
import type { Config } from '../config/config.js';
import { PromptPayloadDto, RoleEnum } from './dto/prompt.dto.js';

type ChatMessage = { role: RoleEnum; content: string };
type ChatResult = { model: string; reply: string; rawReply: string };

const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  claude: 'https://api.anthropic.com',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai/api/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  ollama: 'http://127.0.0.1:11434',
};

@Injectable()
export class ChatClientService {
  private readonly logger = new Logger(ChatClientService.name);

  constructor(@Inject(APP_CONFIG) private readonly config: Config) {}

  /** Send a prompt using the API configured by CHAT_CLIENT. */
  async prompt(promptPayload: PromptPayloadDto): Promise<ChatResult> {
    const client = this.config.chat.client;
    const model = promptPayload.model || this.config.chat.model;
    const baseUrl = (
      this.config.chat.base_url || DEFAULT_BASE_URLS[client]
    )?.replace(/\/+$/, '');

    if (!baseUrl) {
      throw new InternalServerErrorException(
        `Unsupported chat client "${client}". Configure CHAT_BASE_URL or use a supported client.`,
      );
    }

    const messages: ChatMessage[] = [];
    if (promptPayload.systemPrompt?.trim()) {
      messages.push({
        role: RoleEnum.SYSTEM,
        content: promptPayload.systemPrompt,
      });
    }
    messages.push({
      role: promptPayload.role || RoleEnum.USER,
      content: promptPayload.prompt,
    });

    this.logger.log(
      `Chat request client=${client} model=${model} promptLength=${promptPayload.prompt.length}`,
    );

    try {
      let response: { data: unknown };
      if (client === 'ollama') {
        response = await axios.post(
          `${baseUrl}/api/chat`,
          { model, messages, stream: false },
          { timeout: this.config.chat.timeout_ms },
        );
      } else if (client === 'anthropic' || client === 'claude') {
        const system = messages
          .filter((message) => message.role === RoleEnum.SYSTEM)
          .map((message) => message.content)
          .join('\n\n');
        const anthropicMessages = messages
          .filter((message) => message.role !== RoleEnum.SYSTEM)
          .map((message) => ({
            role: message.role === RoleEnum.ASSISTANT ? 'assistant' : 'user',
            content: message.content,
          }));
        response = await axios.post(
          `${baseUrl}/v1/messages`,
          {
            model,
            max_tokens: 4096,
            ...(system ? { system } : {}),
            messages: anthropicMessages,
          },
          {
            timeout: this.config.chat.timeout_ms,
            headers: {
              'x-api-key': this.config.chat.api_key,
              'anthropic-version': '2023-06-01',
              'content-type': 'application/json',
            },
          },
        );
      } else {
        // OpenAI-compatible chat completions are used by OpenAI, DeepSeek,
        // OpenRouter, NVIDIA NIM, and compatible local/self-hosted servers.
        response = await axios.post(
          `${baseUrl}/chat/completions`,
          { model, messages },
          {
            timeout: this.config.chat.timeout_ms,
            headers: {
              ...(this.config.chat.api_key
                ? { Authorization: `Bearer ${this.config.chat.api_key}` }
                : {}),
              'content-type': 'application/json',
            },
          },
        );
      }

      const result = this.parseResponse(client, response.data, model);
      this.logger.log(
        `Chat response client=${client} model=${result.model} replyLength=${result.reply.length}`,
      );
      return result;
    } catch (error: unknown) {
      const detail = this.getErrorMessage(error);
      this.logger.error(`Chat request failed client=${client}: ${detail}`);
      throw new InternalServerErrorException(
        `Failed to communicate with ${client} chat API: ${detail}`,
      );
    }
  }

  /** Backward-compatible method name; new callers should use prompt(). */
  async chat(payload: PromptPayloadDto): Promise<ChatResult> {
    return this.prompt(payload);
  }

  private parseResponse(
    client: string,
    data: unknown,
    requestedModel: string,
  ): ChatResult {
    const body = this.asRecord(data);
    let rawReply = '';
    let model = requestedModel;

    if (client === 'ollama') {
      const message = this.asRecord(body.message);
      rawReply = this.textValue(message.content);
      model = this.textValue(body.model) || requestedModel;
    } else if (client === 'anthropic' || client === 'claude') {
      rawReply = Array.isArray(body.content)
        ? body.content
            .map((item) => this.textValue(this.asRecord(item).text))
            .filter(Boolean)
            .join('\n')
        : '';
      model = this.textValue(body.model) || requestedModel;
    } else {
      const choices = Array.isArray(body.choices) ? body.choices : [];
      const choice = this.asRecord(choices[0]);
      const message = this.asRecord(choice.message);
      rawReply = this.contentValue(message.content);
      model = this.textValue(body.model) || requestedModel;
    }

    if (!rawReply.trim()) {
      throw new Error('The chat API returned an empty response');
    }

    // Some local reasoning models include their private reasoning in-band.
    const reply = rawReply.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
    return { model, reply, rawReply };
  }

  private contentValue(value: unknown): string {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      return value
        .map((part) => this.textValue(this.asRecord(part).text))
        .filter(Boolean)
        .join('\n');
    }
    return '';
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  }

  private textValue(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private getErrorMessage(error: unknown): string {
    const axiosError = error as AxiosError<{
      error?: { message?: string };
      message?: string;
    }>;
    if (axiosError.isAxiosError) {
      const responseMessage = axiosError.response?.data?.error?.message;
      return responseMessage || axiosError.message || 'request failed';
    }
    return error instanceof Error ? error.message : String(error);
  }
}
