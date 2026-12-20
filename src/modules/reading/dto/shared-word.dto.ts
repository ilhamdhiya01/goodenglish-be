import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
} from '../../../common/token/access-enums';
import type { WordNoteBody } from '../reading.parse';

export const SHARED_WORD_TYPES = ['w', 'col', 'pv', 'ex', 'st', 'cj'] as const;

export class SharedWordQueryDto {
  @IsIn(LEVEL_WIRE_VALUES)
  level!: LevelWire;
}

export class AdminSharedWordQueryDto {
  @IsOptional()
  @IsIn(LEVEL_WIRE_VALUES)
  level?: LevelWire;
}

// Bacaan › "Tambahkan untuk semua pelajar" (admin).
export class CreateSharedWordDto {
  @IsIn(LEVEL_WIRE_VALUES)
  level!: LevelWire;

  @IsIn(SHARED_WORD_TYPES)
  type!: (typeof SHARED_WORD_TYPES)[number];

  @IsString()
  @Matches(/^[A-Za-z][A-Za-z '’-]{0,59}$/, { message: 'shared_word_bad_word' })
  en!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  meaningId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  pron?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  example?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  v2?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  v3?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  source?: string;
}

export class UpdateSharedWordDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  meaningId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  pron?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  v2?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  v3?: string;
}

export class SharedWordDto {
  id!: string;
  level!: LevelWire;
  type!: string;
  en!: string;
  pron!: string;
  meaningId!: string;
  example!: string;
  v2!: string;
  v3!: string;
  source!: string;
  /** The word_notes explanation, when the word needs one. */
  note!: WordNoteBody | null;
  createdBy!: string;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(o: SharedWordDto) {
    Object.assign(this, o);
  }
}
