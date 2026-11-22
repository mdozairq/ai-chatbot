import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { PromptPayloadDto } from './dto/prompt.dto.js';
import { ChatClientService } from './chat-client.service.js';

@Controller('chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(private readonly chatClientService: ChatClientService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async prompt(@Body() payload: PromptPayloadDto) {
    this.logger.log(
      `POST /chat promptLength=${payload.prompt?.length ?? 0} imageCount=${payload.images?.length ?? 0}`,
    );
    return this.chatClientService.prompt(payload);
  }

  @Post('stream')
  @HttpCode(HttpStatus.OK)
  async stream(@Body() payload: PromptPayloadDto, @Res() response: Response) {
    const abortController = new AbortController();
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();
    response.on('close', () => {
      if (!response.writableEnded) abortController.abort();
    });

    try {
      for await (const event of this.chatClientService.promptStream(
        payload,
        abortController.signal,
      )) {
        response.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      response.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
    } finally {
      response.end();
    }
  }
}
