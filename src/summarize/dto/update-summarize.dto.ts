import { PartialType } from '@nestjs/mapped-types';
import { CreateSummarizeDto } from './create-summarize.dto.js';

export class UpdateSummarizeDto extends PartialType(CreateSummarizeDto) {}
