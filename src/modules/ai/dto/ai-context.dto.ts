import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
} from '../../../common/token/access-enums';
import { TUJUAN, type Tujuan } from '../../../common/tujuan';

// What the learner is looking at when they ask. Sent by the frontend (the
// backend doesn't hold the bundled vocabulary), so every field is optional
// and length-capped: it only steers the answer.
export class AiContextDto {
  // Route segment, e.g. "vocab", "review", "grammar".
  @IsOptional()
  @IsString()
  @MaxLength(40)
  page?: string;

  @IsOptional()
  @IsIn(LEVEL_WIRE_VALUES)
  level?: LevelWire;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(52)
  week?: number;

  // Tujuan belajar: examples and scenes follow it.
  @IsOptional()
  @IsIn(TUJUAN)
  tujuan?: Tujuan;

  // The word card the question came from, if any.
  @IsOptional()
  @IsString()
  @MaxLength(120)
  word?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  meaning?: string;

  // The card's own example sentence and its Indonesian meaning, so a word
  // with several senses is explained in the one the card uses.
  @IsOptional()
  @IsString()
  @MaxLength(300)
  example?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  exampleId?: string;

  // "kata kerja", "kolokasi", "phrasal verb", … as the app names it.
  @IsOptional()
  @IsString()
  @MaxLength(20)
  wordType?: string;

  // That word's explanation from the app's notes, flattened to text.
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  note?: string;

  // The Ulang mistake card the question came from (its sentences, the
  // learner's answer and the app's explanation), flattened to text.
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  mistake?: string;

  // That card's right sentence, stored with the question so the thread
  // shows which card it was about.
  @IsOptional()
  @IsString()
  @MaxLength(600)
  card?: string;
}
