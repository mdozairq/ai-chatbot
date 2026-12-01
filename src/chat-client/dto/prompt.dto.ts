import {
  IsArray,
  ArrayMaxSize,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export enum RoleEnum {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
}

export class PromptPayloadDto {
  @IsString()
  @IsNotEmpty({ message: 'Prompt cannot be empty' })
  @MaxLength(20_000)
  prompt: string;

  @IsString()
  @IsOptional()
  @MaxLength(4_000)
  systemPrompt?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  model?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  conversationId?: string;

  @IsArray()
  @ArrayMaxSize(1)
  @IsString({ each: true })
  @MaxLength(11_200_000, { each: true })
  @IsOptional()
  images?: string[];
}
