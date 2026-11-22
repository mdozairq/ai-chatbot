import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChatLog, ChatLogStatus } from './schemas/chat-log.schema.js';

export interface StartChatLog {
  requestId: string;
  conversationId: string;
  provider: string;
  requestedModel: string;
  request: Record<string, unknown>;
}

export interface CompleteChatLog {
  resolvedModel: string;
  response: Record<string, unknown>;
  tokenUsage: Record<string, unknown>;
  providerCalls: Record<string, unknown>[];
  toolCalls: Record<string, unknown>[];
  durationMs: number;
}

@Injectable()
export class ChatLogService {
  constructor(
    @InjectModel(ChatLog.name) private readonly model: Model<ChatLog>,
  ) {}

  async start(input: StartChatLog): Promise<void> {
    await this.model.create({ ...input, status: ChatLogStatus.STARTED });
  }

  async complete(requestId: string, result: CompleteChatLog): Promise<void> {
    await this.model
      .updateOne(
        { requestId },
        { $set: { ...result, status: ChatLogStatus.SUCCEEDED } },
      )
      .exec();
  }

  async fail(
    requestId: string,
    error: Record<string, unknown>,
    durationMs: number,
    providerCalls: Record<string, unknown>[],
    toolCalls: Record<string, unknown>[],
    tokenUsage: Record<string, unknown>,
  ): Promise<void> {
    await this.model
      .updateOne(
        { requestId },
        {
          $set: {
            status: ChatLogStatus.FAILED,
            error,
            durationMs,
            providerCalls,
            toolCalls,
            tokenUsage,
          },
        },
      )
      .exec();
  }
}
