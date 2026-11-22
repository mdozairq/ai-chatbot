import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
} from '@nestjs/common';
import { CreateSummarizeDto } from './dto/create-summarize.dto.js';
import { SummarizeService } from './summarize.service.js';

@Controller('summarize')
export class SummarizeController {
  private readonly logger = new Logger(SummarizeController.name);

  constructor(private readonly summarizeService: SummarizeService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() createSummarizeDto: CreateSummarizeDto) {
    this.logger.log(
      `POST /summarize textLength=${createSummarizeDto.text?.length ?? 0}`,
    );
    return this.summarizeService.summarize(createSummarizeDto);
  }

}
