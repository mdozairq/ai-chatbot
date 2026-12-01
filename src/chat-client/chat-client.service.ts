import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import axios, { type AxiosError } from 'axios';
import { createHash, randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { APP_CONFIG } from '../config/config.module.js';
import type { Config } from '../config/config.js';
import { PromptPayloadDto, RoleEnum } from './dto/prompt.dto.js';
import { ChatToolsService } from './chat-tools.service.js';
import { IMAGE_MIME_TYPES } from './image-input.js';
import {
  ChatLogService,
  type CompleteChatLog,
} from '../chat-log/chat-log.service.js';

type ProviderReply = { model: string; reply: string; rawReply: string };
type ChatResult = ProviderReply & {
  requestId: string;
  conversationId: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
};
type ToolCall = { id: string; name: string; arguments: unknown };
type ChatMessage = Record<string, unknown>;
type StreamEvent =
  | { type: 'start'; requestId: string; conversationId: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      requestId: string;
      conversationId: string;
      model: string;
      usage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      };
    }
  | { type: 'error'; message: string };

const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  claude: 'https://api.anthropic.com',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai/api/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  ollama: 'http://127.0.0.1:11434',
};
const MAX_TOOL_ROUNDS = 5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

@Injectable()
export class ChatClientService {
  private readonly logger = new Logger(ChatClientService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: Config,
    @Inject(ChatToolsService) private readonly chatTools: ChatToolsService,
    @Inject(ChatLogService) private readonly chatLog: ChatLogService,
  ) {}

  /** Send a prompt and execute any supported tool calls before returning. */
  async prompt(promptPayload: PromptPayloadDto, userId: string): Promise<ChatResult> {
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

    const systemPrompt = promptPayload.systemPrompt?.trim();
    const images = (promptPayload.images ?? []).map((image) =>
      this.validateImageDataUrl(image),
    );
    const automaticCalculation =
      images.length === 0 && !systemPrompt
        ? this.chatTools.tryCalculatePrompt(promptPayload.prompt)
        : undefined;
    const messages: ChatMessage[] = [];
    if (systemPrompt && client !== 'anthropic' && client !== 'claude') {
      messages.push({ role: RoleEnum.SYSTEM, content: systemPrompt });
    }
    if (promptPayload.conversationId && !automaticCalculation) {
      const priorMessages = await this.chatLog.getRecentMessages(
        userId,
        promptPayload.conversationId,
      );
      messages.push(...priorMessages);
    }
    messages.push({
      role: RoleEnum.USER,
      content: this.openAiContent(promptPayload.prompt, images),
    });
    const headers = this.headersFor(client);
    const requestId = randomUUID();
    const conversationId = promptPayload.conversationId || randomUUID();
    const startedAt = Date.now();
    const providerCalls: Record<string, unknown>[] = [];
    const toolCallLogs: Record<string, unknown>[] = [];
    const totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    await this.chatLog.start({
      requestId,
      conversationId,
      userId,
      provider: automaticCalculation ? 'calculator' : client,
      requestedModel: model,
      request: {
        apiBaseUrl: automaticCalculation ? 'local' : this.safeBaseUrl(baseUrl),
        configuredProvider: client,
        configuredModel: model,
        systemPrompt,
        prompt: promptPayload.prompt,
        role: RoleEnum.USER,
        toolsEnabled: true,
        ...(automaticCalculation ? { automaticTool: 'calculator' } : {}),
        images: images.map((image) => this.imageAuditMetadata(image)),
      },
    });

    this.logger.log(
      `Chat request id=${requestId} client=${client} model=${model} promptLength=${promptPayload.prompt.length}`,
    );

    try {
      if (automaticCalculation) {
        const reply = `${automaticCalculation.expression} = ${automaticCalculation.result}`;
        const durationMs = Date.now() - startedAt;
        await this.chatLog.complete(requestId, {
          resolvedModel: 'calculator',
          response: { reply, rawReply: reply },
          tokenUsage: totalUsage,
          providerCalls,
          toolCalls: [
            {
              id: randomUUID(),
              name: 'calculator',
              arguments: { expression: automaticCalculation.expression },
              result: automaticCalculation.result,
              durationMs,
              automatic: true,
            },
          ],
          durationMs,
        });
        return {
          model: 'calculator',
          reply,
          rawReply: reply,
          requestId,
          conversationId,
          usage: totalUsage,
        };
      }

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const providerCallStartedAt = Date.now();
        const data = await this.request(
          client,
          baseUrl,
          model,
          messages,
          systemPrompt,
          headers,
        );
        const usage = this.extractTokenUsage(client, data);
        totalUsage.promptTokens += usage.promptTokens;
        totalUsage.completionTokens += usage.completionTokens;
        totalUsage.totalTokens += usage.totalTokens;
        providerCalls.push({
          round: round + 1,
          requestMessages: this.auditMessages(messages),
          response: data,
          usage,
          durationMs: Date.now() - providerCallStartedAt,
        });
        const toolCalls = this.readToolCalls(client, data);
        if (toolCalls.length === 0) {
          const result = this.parseResponse(client, data, model);
          const logResult: CompleteChatLog = {
            resolvedModel: result.model,
            response: { reply: result.reply, rawReply: result.rawReply },
            tokenUsage: totalUsage,
            providerCalls,
            toolCalls: toolCallLogs,
            durationMs: Date.now() - startedAt,
          };
          await this.chatLog.complete(requestId, logResult);
          this.logger.log(
            `Chat response id=${requestId} client=${client} model=${result.model} replyLength=${result.reply.length} totalTokens=${totalUsage.totalTokens}`,
          );
          return { ...result, requestId, conversationId, usage: totalUsage };
        }

        // Preserve the provider's assistant tool-call message for the next turn.
        this.appendAssistantToolMessage(client, messages, data);
        const results = await Promise.all(
          toolCalls.map(async (call, index) => ({
            call,
            startedAt: Date.now(),
            result:
              index < 8
                ? await this.executeTool(call)
                : {
                    error: 'The request exceeded the per-turn tool call limit.',
                  },
          })),
        );
        toolCallLogs.push(
          ...results.map(({ call, result, startedAt: toolStartedAt }) => ({
            id: call.id,
            name: call.name,
            arguments: call.arguments,
            result,
            durationMs: Date.now() - toolStartedAt,
          })),
        );
        this.appendToolResults(client, messages, results);
        this.logger.log(
          `Executed tools client=${client} count=${results.length} round=${round + 1}`,
        );
      }
      throw new Error(`Tool call limit reached (${MAX_TOOL_ROUNDS} rounds)`);
    } catch (error: unknown) {
      const detail = this.getErrorMessage(error);
      const durationMs = Date.now() - startedAt;
      await this.chatLog.fail(
        requestId,
        {
          name: error instanceof Error ? error.name : 'Error',
          message: detail,
          stack: error instanceof Error ? error.stack : undefined,
          ...this.providerErrorDetails(error),
        },
        durationMs,
        providerCalls,
        toolCallLogs,
        totalUsage,
      );
      this.logger.error(
        `Chat request failed id=${requestId} client=${client}: ${detail}`,
      );
      throw new InternalServerErrorException(
        `Chat request ${requestId} failed for ${client}: ${detail}`,
      );
    }
  }

  /** Stream provider text deltas as they arrive; tool calls remain on /chat. */
  async *promptStream(
    promptPayload: PromptPayloadDto,
    userId: string,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamEvent> {
    const client = this.config.chat.client;
    const model = promptPayload.model || this.config.chat.model;
    const baseUrl = (
      this.config.chat.base_url || DEFAULT_BASE_URLS[client]
    )?.replace(/\/+$/, '');
    if (!baseUrl) {
      yield { type: 'error', message: `Unsupported chat client "${client}"` };
      return;
    }

    const images = (promptPayload.images ?? []).map((image) =>
      this.validateImageDataUrl(image),
    );
    const systemPrompt = promptPayload.systemPrompt?.trim();
    const automaticCalculation =
      images.length === 0 && !systemPrompt
        ? this.chatTools.tryCalculatePrompt(promptPayload.prompt)
        : undefined;
    const messages: ChatMessage[] = [];
    if (systemPrompt && client !== 'anthropic' && client !== 'claude') {
      messages.push({ role: RoleEnum.SYSTEM, content: systemPrompt });
    }
    if (promptPayload.conversationId && !automaticCalculation) {
      const priorMessages = await this.chatLog.getRecentMessages(
        userId,
        promptPayload.conversationId,
      );
      messages.push(...priorMessages);
    }
    messages.push({
      role: RoleEnum.USER,
      content: this.openAiContent(promptPayload.prompt, images),
    });

    const requestId = randomUUID();
    const conversationId = promptPayload.conversationId || randomUUID();
    const startedAt = Date.now();
    const replyParts: string[] = [];
    const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const headers = {
      ...this.headersFor(client),
      Accept: 'text/event-stream',
    };

    await this.chatLog.start({
      requestId,
      conversationId,
      userId,
      provider: automaticCalculation ? 'calculator' : client,
      requestedModel: model,
      request: {
        apiBaseUrl: automaticCalculation ? 'local' : this.safeBaseUrl(baseUrl),
        configuredProvider: client,
        configuredModel: model,
        systemPrompt,
        prompt: promptPayload.prompt,
        role: RoleEnum.USER,
        streaming: true,
        toolsEnabled: Boolean(automaticCalculation),
        ...(automaticCalculation ? { automaticTool: 'calculator' } : {}),
        images: images.map((image) => this.imageAuditMetadata(image)),
      },
    });

    yield { type: 'start', requestId, conversationId };

    try {
      if (automaticCalculation) {
        const reply = `${automaticCalculation.expression} = ${automaticCalculation.result}`;
        const durationMs = Date.now() - startedAt;
        await this.chatLog.complete(requestId, {
          resolvedModel: 'calculator',
          response: { reply, rawReply: reply },
          tokenUsage: usage,
          providerCalls: [],
          toolCalls: [
            {
              id: randomUUID(),
              name: 'calculator',
              arguments: { expression: automaticCalculation.expression },
              result: automaticCalculation.result,
              durationMs,
              automatic: true,
            },
          ],
          durationMs,
        });
        yield { type: 'delta', text: reply };
        yield { type: 'done', requestId, conversationId, model: 'calculator', usage };
        return;
      }

      const stream = await this.startTextStream(
        client,
        baseUrl,
        model,
        messages,
        systemPrompt,
        headers,
        signal,
      );
      for await (const part of this.readTextStream(client, stream)) {
        if (part.text) {
          replyParts.push(part.text);
          yield { type: 'delta', text: part.text };
        }
        if (part.usage) {
          if (part.usage.promptTokens > 0) {
            usage.promptTokens = part.usage.promptTokens;
          }
          if (part.usage.completionTokens > 0) {
            usage.completionTokens = part.usage.completionTokens;
          }
          usage.totalTokens = Math.max(
            usage.totalTokens,
            part.usage.totalTokens,
            usage.promptTokens + usage.completionTokens,
          );
        }
      }
      const rawReply = replyParts.join('');
      if (!rawReply.trim())
        throw new Error('The chat API returned an empty response');

      const durationMs = Date.now() - startedAt;
      await this.chatLog.complete(requestId, {
        resolvedModel: model,
        response: { reply: rawReply.trim(), rawReply },
        tokenUsage: usage,
        providerCalls: [
          {
            round: 1,
            requestMessages: this.auditMessages(messages),
            streaming: true,
            durationMs,
            usage,
          },
        ],
        toolCalls: [],
        durationMs,
      });
      yield { type: 'done', requestId, conversationId, model, usage };
    } catch (error: unknown) {
      const message = this.getErrorMessage(error);
      await this.chatLog.fail(
        requestId,
        {
          name: error instanceof Error ? error.name : 'Error',
          message,
          stack: error instanceof Error ? error.stack : undefined,
          ...this.providerErrorDetails(error),
        },
        Date.now() - startedAt,
        [],
        [],
        usage,
      );
      yield { type: 'error', message };
    }
  }

  /** Backward-compatible method name; new callers should use prompt(). */
  async chat(payload: PromptPayloadDto, userId: string): Promise<ChatResult> {
    return this.prompt(payload, userId);
  }

  private headersFor(client: string): Record<string, string> {
    if (client === 'anthropic' || client === 'claude') {
      return {
        ...(this.config.chat.api_key
          ? { 'x-api-key': this.config.chat.api_key }
          : {}),
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      };
    }
    return {
      ...(this.config.chat.api_key
        ? { Authorization: `Bearer ${this.config.chat.api_key}` }
        : {}),
      'content-type': 'application/json',
      Accept: 'application/json',
    };
  }

  private async request(
    client: string,
    baseUrl: string,
    model: string,
    messages: ChatMessage[],
    systemPrompt: string | undefined,
    headers: Record<string, string>,
  ): Promise<unknown> {
    const timeout = this.config.chat.timeout_ms;
    if (client === 'ollama') {
      const { data } = await axios.post(
        `${baseUrl}/api/chat`,
        {
          model,
          messages: this.toOllamaMessages(messages),
          stream: false,
          tools: this.chatTools.definitions,
        },
        { timeout, headers },
      );
      return data;
    }
    if (client === 'anthropic' || client === 'claude') {
      const anthropicMessages = messages
        .filter((message) => message.role !== RoleEnum.SYSTEM)
        .map((message) => message);
      const { data } = await axios.post(
        `${baseUrl}/v1/messages`,
        {
          model,
          max_tokens: 4096,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: this.toAnthropicMessages(anthropicMessages),
          tools: this.chatTools.definitions.map((tool) => ({
            name: tool.function.name,
            description: tool.function.description,
            input_schema: tool.function.parameters,
          })),
        },
        { timeout, headers },
      );
      return data;
    }

    const isNvidiaMinimax =
      client === 'nvidia' && model === 'minimaxai/minimax-m3.1-flash';
    const nvidiaOptions =
      client === 'nvidia'
        ? isNvidiaMinimax
          ? {
              max_tokens: 16384,
              stream: false,
              seed: 0,
              temperature: 1,
              top_p: 0.95,
            }
          : {
              max_tokens: 4096,
              stream: false,
              temperature: 0.5,
              top_p: 1,
              frequency_penalty: 0,
              presence_penalty: 0,
              reasoning_effort: 'high',
            }
        : {};
    const { data } = await axios.post(
      `${baseUrl}/chat/completions`,
      {
        model,
        messages,
        tools: this.chatTools.definitions,
        tool_choice: 'auto',
        ...nvidiaOptions,
      },
      {
        timeout,
        headers,
        ...(client === 'nvidia' ? { responseType: 'json' } : {}),
      },
    );
    return data;
  }

  private async startTextStream(
    client: string,
    baseUrl: string,
    model: string,
    messages: ChatMessage[],
    systemPrompt: string | undefined,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<AsyncIterable<unknown>> {
    const config = {
      timeout: this.config.chat.timeout_ms,
      headers,
      signal,
      responseType: 'stream' as const,
    };
    if (client === 'ollama') {
      const { data } = await axios.post(
        `${baseUrl}/api/chat`,
        { model, messages: this.toOllamaMessages(messages), stream: true },
        config,
      );
      return data as AsyncIterable<unknown>;
    }
    if (client === 'anthropic' || client === 'claude') {
      const { data } = await axios.post(
        `${baseUrl}/v1/messages`,
        {
          model,
          max_tokens: 4096,
          stream: true,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: this.toAnthropicMessages(
            messages.filter((message) => message.role !== RoleEnum.SYSTEM),
          ),
        },
        config,
      );
      return data as AsyncIterable<unknown>;
    }

    const isNvidiaMinimax =
      client === 'nvidia' && model === 'minimaxai/minimax-m3.1-flash';
    const nvidiaOptions =
      client === 'nvidia'
        ? isNvidiaMinimax
          ? {
              max_tokens: 16384,
              seed: 0,
              temperature: 1,
              top_p: 0.95,
              stream_options: { include_usage: true },
            }
          : {
              max_tokens: 4096,
              temperature: 0.5,
              top_p: 1,
              frequency_penalty: 0,
              presence_penalty: 0,
              reasoning_effort: 'high',
              stream_options: { include_usage: true },
            }
        : {};
    const usageOptions =
      client === 'openai' ? { stream_options: { include_usage: true } } : {};
    const { data } = await axios.post(
      `${baseUrl}/chat/completions`,
      { model, messages, stream: true, ...usageOptions, ...nvidiaOptions },
      config,
    );
    return data as AsyncIterable<unknown>;
  }

  private async *readTextStream(
    client: string,
    stream: AsyncIterable<unknown>,
  ): AsyncGenerator<{
    text?: string;
    usage?: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    };
  }> {
    if (client === 'ollama') {
      for await (const line of this.readLines(stream)) {
        if (!line.trim()) continue;
        const chunk = this.asRecord(JSON.parse(line));
        const content = this.textValue(this.asRecord(chunk.message).content);
        if (content) yield { text: content };
        if (chunk.done === true || chunk.prompt_eval_count !== undefined) {
          yield { usage: this.extractTokenUsage(client, chunk) };
        }
      }
      return;
    }

    for await (const payload of this.readSsePayloads(stream)) {
      if (payload === '[DONE]') continue;
      const event = this.asRecord(JSON.parse(payload));
      if (client === 'anthropic' || client === 'claude') {
        if (event.type === 'message_start') {
          const providerUsage = this.asRecord(
            this.asRecord(event.message).usage,
          );
          const promptTokens = this.tokenCount(providerUsage.input_tokens);
          yield {
            usage: {
              promptTokens,
              completionTokens: 0,
              totalTokens: promptTokens,
            },
          };
        } else if (event.type === 'content_block_delta') {
          const delta = this.asRecord(event.delta);
          if (delta.type === 'text_delta' && typeof delta.text === 'string') {
            yield { text: delta.text };
          }
        } else if (event.type === 'message_delta') {
          const completionTokens = this.tokenCount(
            this.asRecord(event.usage).output_tokens,
          );
          yield {
            usage: {
              promptTokens: 0,
              completionTokens,
              totalTokens: completionTokens,
            },
          };
        }
      } else {
        const choices = Array.isArray(event.choices) ? event.choices : [];
        const delta = this.asRecord(this.asRecord(choices[0]).delta);
        if (typeof delta.content === 'string' && delta.content) {
          yield { text: delta.content };
        }
        if (event.usage) {
          yield { usage: this.extractTokenUsage(client, event) };
        }
      }
    }
  }

  private async *readLines(
    stream: AsyncIterable<unknown>,
  ): AsyncGenerator<string> {
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    for await (const chunk of stream) {
      buffer += Buffer.isBuffer(chunk) ? decoder.write(chunk) : String(chunk);
      let boundary: number;
      while ((boundary = buffer.indexOf('\n')) >= 0) {
        yield buffer.slice(0, boundary).replace(/\r$/, '');
        buffer = buffer.slice(boundary + 1);
      }
    }
    buffer += decoder.end();
    if (buffer) yield buffer.replace(/\r$/, '');
  }

  private async *readSsePayloads(
    stream: AsyncIterable<unknown>,
  ): AsyncGenerator<string> {
    let dataLines: string[] = [];
    for await (const line of this.readLines(stream)) {
      if (line === '') {
        if (dataLines.length) yield dataLines.join('\n');
        dataLines = [];
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length) yield dataLines.join('\n');
  }

  private validateImageDataUrl(value: string): {
    mimeType: string;
    data: string;
    dataUrl: string;
  } {
    const match =
      /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(
        value,
      );
    if (
      !match ||
      !Object.values(IMAGE_MIME_TYPES).includes(match[1].toLowerCase())
    ) {
      throw new BadRequestException(
        'Images must be PNG, JPEG, or WebP base64 data URLs',
      );
    }
    const data = match[2];
    const bytes = Buffer.from(data, 'base64');
    if (
      bytes.length === 0 ||
      bytes.length > MAX_IMAGE_BYTES ||
      bytes.toString('base64') !== data
    ) {
      throw new BadRequestException(
        'Image data is invalid, empty, or exceeds the 8 MB limit',
      );
    }
    return {
      mimeType: match[1].toLowerCase(),
      data,
      dataUrl: `data:${match[1].toLowerCase()};base64,${data}`,
    };
  }

  private openAiContent(
    prompt: string,
    images: Array<{ dataUrl: string }>,
  ): string | Array<Record<string, unknown>> {
    if (images.length === 0) return prompt;
    return [
      { type: 'text', text: prompt },
      ...images.map((image) => ({
        type: 'image_url',
        image_url: { url: image.dataUrl },
      })),
    ];
  }

  private toAnthropicMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((message) => {
      if (!Array.isArray(message.content)) return message;
      const content = message.content.map((part) => {
        const item = this.asRecord(part);
        if (item.type === 'text') return item;
        if (item.type === 'image_url') {
          const url = this.asRecord(item.image_url).url;
          if (typeof url !== 'string') throw new Error('Invalid image content');
          const image = this.validateImageDataUrl(url);
          return {
            type: 'image',
            source: {
              type: 'base64',
              media_type: image.mimeType,
              data: image.data,
            },
          };
        }
        return item;
      });
      return { ...message, content };
    });
  }

  private toOllamaMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((message) => {
      if (!Array.isArray(message.content)) return message;
      const content: string[] = [];
      const images: string[] = [];
      for (const part of message.content) {
        const item = this.asRecord(part);
        if (item.type === 'text' && typeof item.text === 'string') {
          content.push(item.text);
        } else if (item.type === 'image_url') {
          const url = this.asRecord(item.image_url).url;
          if (typeof url !== 'string') throw new Error('Invalid image content');
          images.push(this.validateImageDataUrl(url).data);
        }
      }
      return {
        ...message,
        content: content.join('\n'),
        ...(images.length ? { images } : {}),
      };
    });
  }

  private imageAuditMetadata(image: { mimeType: string; data: string }) {
    const bytes = Buffer.from(image.data, 'base64');
    return {
      mimeType: image.mimeType,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  private auditMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((message) => {
      if (!Array.isArray(message.content)) return structuredClone(message);
      const content = message.content.map((part) => {
        const item = this.asRecord(part);
        if (item.type !== 'image_url') return structuredClone(item);
        const url = this.asRecord(item.image_url).url;
        if (typeof url !== 'string')
          return { type: 'image_url', image_url: '[invalid]' };
        const image = this.validateImageDataUrl(url);
        return {
          type: 'image_url',
          image_url: {
            url: `data:${image.mimeType};base64,[omitted]`,
            ...this.imageAuditMetadata(image),
          },
        };
      });
      return { ...structuredClone(message), content };
    });
  }

  private readToolCalls(client: string, data: unknown): ToolCall[] {
    const body = this.asRecord(data);
    if (client === 'anthropic' || client === 'claude') {
      const content = Array.isArray(body.content) ? body.content : [];
      return content.flatMap((item, index) => {
        const block = this.asRecord(item);
        if (block.type !== 'tool_use') return [];
        return [
          {
            id: this.textValue(block.id) || `tool-${index}`,
            name: this.textValue(block.name),
            arguments: block.input,
          },
        ];
      });
    }

    const message =
      client === 'ollama'
        ? this.asRecord(body.message)
        : this.asRecord(
            this.asRecord(
              this.asRecord(
                (Array.isArray(body.choices) ? body.choices : [])[0],
              ).message,
            ),
          );
    const toolCalls = Array.isArray(message.tool_calls)
      ? message.tool_calls
      : [];
    return toolCalls.flatMap((item, index) => {
      const call = this.asRecord(item);
      const fn = this.asRecord(call.function);
      if (!this.textValue(fn.name)) return [];
      return [
        {
          id: this.textValue(call.id) || `tool-${index}`,
          name: this.textValue(fn.name),
          arguments: fn.arguments,
        },
      ];
    });
  }

  private async executeTool(call: ToolCall): Promise<unknown> {
    try {
      const args =
        typeof call.arguments === 'string'
          ? JSON.parse(call.arguments)
          : call.arguments;
      return await this.chatTools.execute(call.name, args);
    } catch (error: unknown) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  private appendAssistantToolMessage(
    client: string,
    messages: ChatMessage[],
    data: unknown,
  ): void {
    const body = this.asRecord(data);
    if (client === 'anthropic' || client === 'claude') {
      messages.push({ role: 'assistant', content: body.content });
    } else if (client === 'ollama') {
      messages.push(this.asRecord(body.message));
    } else {
      const choices = Array.isArray(body.choices) ? body.choices : [];
      messages.push(this.asRecord(this.asRecord(choices[0]).message));
    }
  }

  private appendToolResults(
    client: string,
    messages: ChatMessage[],
    results: Array<{ call: ToolCall; result: unknown }>,
  ): void {
    if (client === 'anthropic' || client === 'claude') {
      messages.push({
        role: 'user',
        content: results.map(({ call, result }) => ({
          type: 'tool_result',
          tool_use_id: call.id,
          content: this.stringify(result),
        })),
      });
    } else if (client === 'ollama') {
      for (const { call, result } of results) {
        messages.push({
          role: 'tool',
          tool_name: call.name,
          content: this.stringify(result),
        });
      }
    } else {
      for (const { call, result } of results) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: this.stringify(result),
        });
      }
    }
  }

  private parseResponse(
    client: string,
    data: unknown,
    requestedModel: string,
  ): ProviderReply {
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
      rawReply = this.contentValue(this.asRecord(choice.message).content);
      model = this.textValue(body.model) || requestedModel;
    }
    if (!rawReply.trim())
      throw new Error('The chat API returned an empty response');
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

  private extractTokenUsage(client: string, data: unknown) {
    const body = this.asRecord(data);
    const rawUsage = this.asRecord(body.usage);
    const promptTokens = this.tokenCount(
      rawUsage.prompt_tokens ?? rawUsage.input_tokens ?? body.prompt_eval_count,
    );
    const completionTokens = this.tokenCount(
      rawUsage.completion_tokens ?? rawUsage.output_tokens ?? body.eval_count,
    );
    const totalTokens = this.tokenCount(
      rawUsage.total_tokens,
      promptTokens + completionTokens,
    );
    return {
      provider: client,
      promptTokens,
      completionTokens,
      totalTokens,
      raw: rawUsage,
    };
  }

  private tokenCount(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  private safeBaseUrl(baseUrl: string): string {
    try {
      const url = new URL(baseUrl);
      return `${url.protocol}//${url.host}${url.pathname}`;
    } catch {
      return 'custom endpoint';
    }
  }

  private providerErrorDetails(
    error: unknown,
  ): Record<string, unknown> | undefined {
    const axiosError = error as AxiosError<unknown>;
    if (!axiosError.isAxiosError) return undefined;
    const providerResponse = axiosError.response?.data;
    return {
      providerStatus: axiosError.response?.status,
      providerCode: axiosError.code,
      ...(providerResponse === null ||
      typeof providerResponse === 'string' ||
      (typeof providerResponse === 'object' && !('pipe' in providerResponse))
        ? { providerResponse }
        : {}),
    };
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  }

  private textValue(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private stringify(value: unknown): string {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  private getErrorMessage(error: unknown): string {
    const axiosError = error as AxiosError<{
      error?: { message?: string };
      message?: string;
    }>;
    if (axiosError.isAxiosError) {
      return (
        axiosError.response?.data?.error?.message ||
        axiosError.message ||
        'request failed'
      );
    }
    return error instanceof Error ? error.message : String(error);
  }
}
