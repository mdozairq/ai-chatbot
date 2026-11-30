import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Post,
  Req,
  ValidationPipe,
} from '@nestjs/common';
import type { Request } from 'express';
import { CreateSummarizeDto } from './dto/create-summarize.dto.js';
import { SummarizeService } from './summarize.service.js';
import { Roles } from '../role/role-decorators.js';
import { Role } from '../role/role.enum.js';
import type { GoogleUser } from '../auth/auth.service.js';

@Controller('summarize')
@Roles(Role.USER)
export class SummarizeController {
  private readonly logger = new Logger(SummarizeController.name);

  constructor(
    @Inject(SummarizeService)
    private readonly summarizeService: SummarizeService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(
    @Body(new ValidationPipe({ expectedType: CreateSummarizeDto }))
    createSummarizeDto: CreateSummarizeDto,
    @Req() request: Request & { user: GoogleUser },
  ) {
    this.logger.log(
      `POST /summarize textLength=${createSummarizeDto.text?.length ?? 0}`,
    );
    return this.summarizeService.summarize(createSummarizeDto, request.user.sub);
  }

}
