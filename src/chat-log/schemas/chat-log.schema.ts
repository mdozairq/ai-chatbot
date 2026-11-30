import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';

export enum ChatLogStatus {
  STARTED = 'started',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
}

@Schema({ collection: 'chat_logs', timestamps: true, versionKey: false })
export class ChatLog {
  @Prop({ type: String, required: true, unique: true, index: true })
  requestId: string;

  @Prop({ type: String, required: true, index: true })
  conversationId: string;

  @Prop({ type: String, required: true, index: true })
  userId: string;

  @Prop({ type: String, required: true, index: true })
  provider: string;

  @Prop({ type: String, required: true })
  requestedModel: string;

  @Prop({ type: String })
  resolvedModel?: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(ChatLogStatus),
    index: true,
  })
  status: ChatLogStatus;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  request: Record<string, unknown>;

  @Prop({ type: MongooseSchema.Types.Mixed })
  response?: Record<string, unknown>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: () => ({}) })
  tokenUsage: Record<string, unknown>;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  providerCalls: Record<string, unknown>[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  toolCalls: Record<string, unknown>[];

  @Prop({ type: Number })
  durationMs?: number;

  @Prop({ type: MongooseSchema.Types.Mixed })
  error?: Record<string, unknown>;
}

export const ChatLogSchema = SchemaFactory.createForClass(ChatLog);
ChatLogSchema.index({ conversationId: 1, createdAt: -1 });
ChatLogSchema.index({ userId: 1, conversationId: 1, createdAt: -1 });
ChatLogSchema.index({ provider: 1, createdAt: -1 });
ChatLogSchema.index({ status: 1, createdAt: -1 });
