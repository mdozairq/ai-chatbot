import { IsString, MaxLength, MinLength } from 'class-validator';

export class GoogleCredentialDto {
  @IsString()
  @MinLength(100)
  @MaxLength(8192)
  credential: string;
}
