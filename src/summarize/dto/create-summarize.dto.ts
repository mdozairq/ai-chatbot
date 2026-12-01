import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateSummarizeDto {
  @IsString()
  @IsNotEmpty({ message: 'Text to summarize cannot be empty' })
  @MaxLength(40_000)
  text: string;

  @IsString()
  @IsOptional()
  @IsIn(['short', 'medium', 'detailed'], {
    message: 'Length must be short, medium, or detailed',
  })
  length?: 'short' | 'medium' | 'detailed' = 'medium';

  @IsString()
  @IsOptional()
  @IsIn(['paragraph', 'bullets'], {
    message: 'Format must be paragraph or bullets',
  })
  format?: 'paragraph' | 'bullets' = 'bullets';

  @IsString()
  @IsOptional()
  @MaxLength(100)
  conversationId?: string;

  @IsArray()
  @ArrayMaxSize(1)
  @IsString({ each: true })
  @IsOptional()
  images?: string[];
}
