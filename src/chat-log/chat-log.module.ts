import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ChatLogService } from './chat-log.service.js';
import { ChatLog, ChatLogSchema } from './schemas/chat-log.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: ChatLog.name, schema: ChatLogSchema }]),
  ],
  providers: [ChatLogService],
  exports: [ChatLogService],
})
export class ChatLogModule {}
