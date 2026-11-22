import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateSummarizeDto {
  @IsString()
  @IsNotEmpty({ message: 'Text to summarize cannot be empty' })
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
}
