import { Module } from '@nestjs/common';
import { SummarizeService } from './summarize.service.js';
import { SummarizeController } from './summarize.controller.js';
import { ChatClientModule } from '../chat-client/chat-client.module.js';

@Module({
  imports: [ChatClientModule],
  controllers: [SummarizeController],
  providers: [SummarizeService],
})
export class SummarizeModule {}
