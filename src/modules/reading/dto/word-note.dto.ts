import {
  IsBoolean,
  IsIn,
  IsObject,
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

// Bacaan › "Simpan ke Ulang": the explanation of the word being saved.
export class WordNoteRequestDto {
  // Dictionary form, as the lookup returned it ("go", "look after").
  @IsString()
  @Matches(/^[A-Za-z][A-Za-z '’-]{0,59}$/, { message: 'word_note_bad_word' })
  lemma!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  meaningId!: string;

  @IsIn(LEVEL_WIRE_VALUES)
  level!: LevelWire;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  sentence?: string;
}

export class WordNoteResultDto {
  needsNote!: boolean;
  note!: WordNoteBody | null;
  cached!: boolean;

  constructor(o: WordNoteResultDto) {
    Object.assign(this, o);
  }
}

export class WordNoteDto {
  id!: string;
  lemma!: string;
  meaningId!: string;
  level!: LevelWire;
  needsNote!: boolean;
  note!: WordNoteBody | null;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(o: WordNoteDto) {
    Object.assign(this, o);
  }
}

// Admin: correct a note (same shape as stored) or say none is needed.
export class UpdateWordNoteDto {
  @IsOptional()
  @IsBoolean()
  needsNote?: boolean;

  @IsOptional()
  @IsObject()
  note?: WordNoteBody;
}
