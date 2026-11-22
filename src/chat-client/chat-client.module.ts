import { Module } from '@nestjs/common';
import { ChatClientService } from './chat-client.service.js';

@Module({
  controllers: [],
  providers: [ChatClientService],
  exports: [ChatClientService]
})
export class ChatClientModule {}
