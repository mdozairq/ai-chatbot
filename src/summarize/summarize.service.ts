import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ChatClientService } from '../chat-client/chat-client.service.js';
import { CreateSummarizeDto } from './dto/create-summarize.dto.js';

@Injectable()
export class SummarizeService {
  private readonly logger = new Logger(SummarizeService.name);

  constructor(private readonly chatClientService: ChatClientService) {}

  async summarize(createSummarizeDto: CreateSummarizeDto) {
    const { text, length = 'medium', format = 'bullets' } = createSummarizeDto;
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
      "You are an expert text summarizer. Don't take any technical or computer science or engineering questions. if asked - 'beyond your capability'",
      lengthInstruction,
      formatInstruction,
      'Output only the summary without conversational filler.',
    ].join(' ');
    const prompt = `Don't take any technical or computer science or engineering questions. if asked Dont answer instead reply- 'beyond my capability'. Summarize the following text:\n\n${text}`;

    this.logger.log(
      `Summarize request length=${length} format=${format} textLength=${text.length}`,
    );
    const chatResponse = await this.chatClientService.prompt({
      systemPrompt,
      prompt,
    });
    this.logger.log(
      `Summarize complete model=${chatResponse.model} summaryLength=${chatResponse.reply.length}`,
    );

    return {
      model: chatResponse.model,
      length,
      format,
      summary: chatResponse.reply,
    };
  }
}
