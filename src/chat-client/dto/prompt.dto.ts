import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export enum RoleEnum{
    USER = "user",
    ASSISTANT = "assistant",
    SYSTEM = "system"
}

export class PromptPayloadDto {
  @IsString()
  @IsNotEmpty({ message: 'Prompt cannot be empty' })
  prompt: string;

  @IsString()
  @IsOptional()
  systemPrompt?: string;

  @IsString()
  @IsOptional()
  model?: string;

  @IsEnum(RoleEnum)
  @IsOptional()
  role?: RoleEnum
}
