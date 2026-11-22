import { Module } from '@nestjs/common';
import { ChatClientService } from './chat-client.service.js';
import { ChatToolsService } from './chat-tools.service.js';
import { ChatLogModule } from '../chat-log/chat-log.module.js';
import { ChatController } from './chat.controller.js';

@Module({
  controllers: [ChatController],
  imports: [ChatLogModule],
  providers: [ChatClientService, ChatToolsService],
  exports: [ChatClientService],
})
export class ChatClientModule {}
