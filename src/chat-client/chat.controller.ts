import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PromptPayloadDto } from './dto/prompt.dto.js';
import { ChatClientService } from './chat-client.service.js';
import { ChatLogService } from '../chat-log/chat-log.service.js';
import { Roles } from '../role/role-decorators.js';
import { Role } from '../role/role.enum.js';
import type { GoogleUser } from '../auth/auth.service.js';

@Controller('chat')
@Roles(Role.USER)
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(
    @Inject(ChatClientService)
    private readonly chatClientService: ChatClientService,
    @Inject(ChatLogService) private readonly chatLogService: ChatLogService,
  ) {}

  @Get('conversations')
  async listConversations(
    @Query('limit') limit: string | undefined,
    @Req() request: Request & { user: GoogleUser },
  ) {
    const parsedLimit = Number(limit);
    return this.chatLogService.listConversations(
      request.user.sub,
      limit === undefined || !Number.isFinite(parsedLimit) ? 50 : parsedLimit,
    );
  }

  @Get('conversations/:conversationId')
  async getConversation(
    @Param('conversationId') conversationId: string,
    @Req() request: Request & { user: GoogleUser },
  ) {
    return this.chatLogService.getConversation(request.user.sub, conversationId);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async prompt(
    @Body(new ValidationPipe({ expectedType: PromptPayloadDto }))
    payload: PromptPayloadDto,
    @Req() request: Request & { user: GoogleUser },
  ) {
    this.logger.log(
      `POST /chat promptLength=${payload.prompt?.length ?? 0} imageCount=${payload.images?.length ?? 0}`,
    );
    return this.chatClientService.prompt(payload, request.user.sub);
  }

  @Post('stream')
  @HttpCode(HttpStatus.OK)
  async stream(
    @Body(new ValidationPipe({ expectedType: PromptPayloadDto }))
    payload: PromptPayloadDto,
    @Req() request: Request & { user: GoogleUser },
    @Res() response: Response,
  ) {
    const abortController = new AbortController();
    let clientConnected = true;
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();
    response.write(': connected\n\n');
    const heartbeat = setInterval(() => {
      if (clientConnected && !response.writableEnded) {
        response.write(': ping\n\n');
      }
    }, 15_000);
    response.on('close', () => {
      clientConnected = false;
      if (!response.writableEnded) abortController.abort();
    });

    try {
      for await (const event of this.chatClientService.promptStream(
        payload,
        request.user.sub,
        abortController.signal,
      )) {
        if (clientConnected && !response.writableEnded) {
          response.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (clientConnected && !response.writableEnded) {
        response.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
      }
    } finally {
      clearInterval(heartbeat);
      if (!response.writableEnded) response.end();
    }
  }
}
