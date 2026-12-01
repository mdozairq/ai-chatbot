import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UpdateUserProfileDto {
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  @Matches(/^[^\p{Cc}]*$/u, {
    message: 'Display name cannot contain control characters',
  })
  @IsOptional()
  displayName?: string | null;
}
