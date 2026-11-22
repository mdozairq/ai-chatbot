import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
} from '@nestjs/common';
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
}
