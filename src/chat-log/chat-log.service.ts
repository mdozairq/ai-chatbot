import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChatLog, ChatLogStatus } from './schemas/chat-log.schema.js';

export interface StartChatLog {
  requestId: string;
  conversationId: string;
  userId: string;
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

  async listConversations(userId: string, limit = 50) {
    const safeLimit = Number.isFinite(limit)
      ? Math.min(100, Math.max(1, Math.floor(limit)))
      : 50;
    return this.model
      .aggregate([
        { $match: { userId } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: '$conversationId',
            conversationId: { $first: '$conversationId' },
            lastActivity: { $first: '$createdAt' },
            title: { $last: '$request.prompt' },
            turnCount: { $sum: 1 },
            totalTokens: { $sum: { $ifNull: ['$tokenUsage.totalTokens', 0] } },
            model: { $first: '$resolvedModel' },
          },
        },
        { $sort: { lastActivity: -1 } },
        { $limit: safeLimit },
        { $project: { _id: 0 } },
      ])
      .exec();
  }

  async getConversation(userId: string, conversationId: string) {
    const turns = await this.model
      .find({ userId, conversationId })
      .select(
        'requestId conversationId provider requestedModel resolvedModel status request response tokenUsage toolCalls error createdAt durationMs',
      )
      .sort({ createdAt: 1 })
      .lean()
      .exec();
    if (turns.length === 0) {
      throw new NotFoundException('Chat conversation not found');
    }
    return turns;
  }

  async getRecentMessages(
    userId: string,
    conversationId: string,
    limit = 20,
  ): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
    const turns = await this.model
      .find({ userId, conversationId, status: ChatLogStatus.SUCCEEDED })
      .select('request.prompt response.reply')
      .sort({ createdAt: -1 })
      .limit(Math.min(50, Math.max(1, limit)))
      .lean()
      .exec();
    return turns.reverse().flatMap((turn) => {
      const request = turn.request as { prompt?: unknown } | undefined;
      const response = turn.response as { reply?: unknown } | undefined;
      const messages: Array<{ role: 'user' | 'assistant'; content: string }> =
        [];
      if (typeof request?.prompt === 'string') {
        messages.push({ role: 'user', content: request.prompt });
      }
      if (typeof response?.reply === 'string') {
        messages.push({ role: 'assistant', content: response.reply });
      }
      return messages;
    });
  }
}
