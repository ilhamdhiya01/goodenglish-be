import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
} from '../../../common/token/access-enums';
import { TUJUAN, type Tujuan } from '../../../common/tujuan';

export const STATUS_WIRE = ['draft', 'published'] as const;
export type StatusWire = (typeof STATUS_WIRE)[number];

export class LineDto {
  @IsIn(['A', 'B'])
  speaker!: 'A' | 'B';

  @IsString()
  @MaxLength(600)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  note?: string;
}

export class QuestionDto {
  @IsString()
  @MaxLength(300)
  question!: string;

  @IsArray()
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  options!: string[];

  @IsInt()
  answerIndex!: number;

  @IsString()
  @MaxLength(400)
  explanationId!: string;
}

// Admin edit. Content rules are checked as a whole (validateContent).
export class UpdateListeningDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsIn(['dialog', 'monolog'])
  type?: 'dialog' | 'monolog';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines?: LineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => QuestionDto)
  questions?: QuestionDto[];
}

export class AdminListQueryDto {
  @IsOptional()
  @IsIn(LEVEL_WIRE_VALUES)
  level?: LevelWire;

  @IsOptional()
  @IsIn(STATUS_WIRE)
  status?: StatusWire;
}

export class LearnerListQueryDto {
  @IsIn(LEVEL_WIRE_VALUES)
  level!: LevelWire;

  // The learner's goal (Sehari-hari when left out).
  @IsOptional()
  @IsIn(TUJUAN)
  goal?: Tujuan;
}

export class ListeningItemDto {
  id!: string;
  level!: LevelWire;
  week!: number;
  status!: StatusWire;
  type!: 'dialog' | 'monolog';
  title!: string;
  lines!: { speaker: 'A' | 'B'; text: string; note?: string }[];
  questions!: {
    question: string;
    options: string[];
    answerIndex: number;
    explanationId: string;
  }[];
  /** Who speaks (name, gender "f" | "m"); null on older items. */
  speakers!: {
    A: { name: string; gender: 'f' | 'm' };
    B?: { name: string; gender: 'f' | 'm' };
  } | null;
  wordCount!: number;
  createdBy!: string | null;
  publishedAt!: Date | null;
  /** Its WIB day (YYYY-MM-DD). */
  day!: string;
  /** Tujuan belajar it is for; null = every goal. */
  goal!: Tujuan | null;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(partial: Partial<ListeningItemDto>) {
    Object.assign(this, partial);
  }
}
