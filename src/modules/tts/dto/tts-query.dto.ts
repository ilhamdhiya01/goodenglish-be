import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  TTS_SPEED_MAX,
  TTS_SPEED_MIN,
  TTS_TEXT_MAX,
  TTS_VOICES,
} from '../tts.service';

export class TtsQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(TTS_TEXT_MAX)
  text!: string;

  @IsIn(TTS_VOICES)
  voice!: string;

  // Slower paces are made at TTS_SPEED_MIN and stretched by the app.
  @Type(() => Number)
  @IsNumber()
  @Min(TTS_SPEED_MIN)
  @Max(TTS_SPEED_MAX)
  speed!: number;

  // The voice version the app got with its session (SessionDto.ttsVersion).
  @IsOptional()
  @IsString()
  @MaxLength(40)
  v?: string;
}
