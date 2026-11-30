import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { ChatClientService } from '../chat-client/chat-client.service.js';
import { CreateSummarizeDto } from './dto/create-summarize.dto.js';

@Injectable()
export class SummarizeService {
  private readonly logger = new Logger(SummarizeService.name);

  constructor(
    @Inject(ChatClientService)
    private readonly chatClientService: ChatClientService,
  ) {}

  async summarize(createSummarizeDto: CreateSummarizeDto, userId: string) {
    const {
      text,
      length = 'medium',
      format = 'bullets',
      conversationId,
    } = createSummarizeDto;
    if (!text?.trim()) {
      throw new BadRequestException('Text to summarize cannot be empty');
    }
    if (!['short', 'medium', 'detailed'].includes(length)) {
      throw new BadRequestException(
        'Length must be short, medium, or detailed',
      );
    }
    if (!['paragraph', 'bullets'].includes(format)) {
      throw new BadRequestException('Format must be paragraph or bullets');
    }

    const lengthInstruction = {
      short: 'Keep the summary concise (2-3 sentences max).',
      medium: 'Provide a balanced summary covering all main points.',
      detailed:
        'Provide a thorough summary preserving key details and nuances.',
    }[length];

    const formatInstruction =
      format === 'bullets'
        ? 'Format the output as clean bullet points.'
        : 'Format the output as a cohesive paragraph.';

    const systemPrompt = [
      'You are an expert like google.',
      //Don't take any technical or computer science or engineering questions. if asked - 'beyond your capability'",
      lengthInstruction,
      formatInstruction,
      'Output only the answer without conversational filler.',
    ].join(' ');
    const prompt = ` Answer the following text:\n\n${text}`;

    this.logger.log(
      `Summarize request length=${length} format=${format} textLength=${text.length}`,
    );
    const chatResponse = await this.chatClientService.prompt({
      systemPrompt,
      prompt,
      conversationId,
      images: createSummarizeDto.images,
    }, userId);
    this.logger.log(
      `Summarize complete model=${chatResponse.model} summaryLength=${chatResponse.reply.length}`,
    );

    return {
      requestId: chatResponse.requestId,
      conversationId: chatResponse.conversationId,
      model: chatResponse.model,
      usage: chatResponse.usage,
      length,
      format,
      summary: chatResponse.reply,
    };
  }
}
