import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ChatModelApiDto {
  @IsString()
  @IsNotEmpty({ message: 'Prompt cannot be empty' })
  prompt: string;

  @IsString()
  @IsOptional()
  systemPrompt?: string;

  @IsString()
  @IsOptional()
  model?: string;
}
