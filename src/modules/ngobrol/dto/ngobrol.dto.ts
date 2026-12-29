import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
} from '../../../common/token/access-enums';
import type { CheatRuleId } from '../../../common/cheat-rules';
import type { MistakeCategory } from '../../../common/mistake-categories';

export const NGOBROL_TOPICS = [
  'rutinitas',
  'kenalan',
  'makanan',
  'akhir-pekan',
  'pekerjaan',
  'bebas',
] as const;
export type NgobrolTopic = (typeof NGOBROL_TOPICS)[number];

// "AI menunggu": seconds of silence before the AI answers.
export const WAIT_SECONDS = [1, 2, 3] as const;
export type WaitSeconds = (typeof WAIT_SECONDS)[number];

export class StartNgobrolDto {
  @IsIn(NGOBROL_TOPICS)
  topic!: NgobrolTopic;

  @IsIn(LEVEL_WIRE_VALUES)
  level!: LevelWire;

  @IsIn(WAIT_SECONDS)
  wait!: WaitSeconds;
}

export class ResumeNgobrolDto {
  @IsIn(WAIT_SECONDS)
  wait!: WaitSeconds;

  // Seconds since the talk dropped, given back up to LOST_MAX_SEC per talk.
  // Ignored after a pause: the clock already stood still.
  @IsOptional()
  @IsInt()
  @Min(0)
  lostSec?: number;
}

export class NgobrolLineDto {
  @IsIn(['ai', 'user'])
  role!: 'ai' | 'user';

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text!: string;
}

// Sent when the talk pauses or ends: everything said so far.
export class TalkNgobrolDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => NgobrolLineDto)
  transcript?: NgobrolLineDto[];
}

export class RemovedNgobrolDto {
  // Ids of every correction marked "Aku tidak bilang begitu".
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  @Min(0, { each: true })
  removed!: number[];
}

export class HelpNgobrolDto {
  // What the AI just said, as the browser has it.
  @IsString()
  @IsNotEmpty()
  @MaxLength(800)
  text!: string;
}

export class TranscribeNgobrolDto {
  // '1' = the learner may still be speaking: quick rather than precise.
  @IsOptional()
  @IsIn(['1'])
  draft?: '1';
}

export class NgobrolTextDto {
  // Exactly what was said, mistakes included; '' = no speech in it.
  text!: string;
  // false = from the quick Whisper model: ask again once the learner is done.
  final!: boolean;
  // Written by Gemini. Whisper's words are not worth replacing the live ones.
  sure = false;

  constructor(partial: Partial<NgobrolTextDto>) {
    Object.assign(this, partial);
  }
}

export interface Sentence {
  en: string;
  id: string;
}

// "Arti" and "Bantu aku": one answer for both.
export class NgobrolHelpDto {
  // All of what the AI said, in Indonesian.
  meaning!: string;
  // The question to answer.
  question!: Sentence;
  // Ways to begin an answer; "…" is for the learner to fill in.
  starts!: Sentence[];

  constructor(partial: Partial<NgobrolHelpDto>) {
    Object.assign(this, partial);
  }
}

export class NgobrolUsageDto {
  // Talks this calendar week (Monday to Sunday WIB).
  used!: number;
  // null = unlimited.
  limit!: number | null;
  // Longest talk, in seconds.
  maxSec!: number;

  constructor(partial: Partial<NgobrolUsageDto>) {
    Object.assign(this, partial);
  }
}

// What the browser needs to open the WebSocket to Google.
export class NgobrolPassDto {
  id!: string;
  // One use, and only for this model and these instructions.
  token!: string;
  model!: string;
  // For the WebSockets that write the learner's words while they speak, a new
  // one each turn. Null when Google gave none.
  words!: { token: string; model: string } | null;
  remainingSec!: number;

  constructor(partial: Partial<NgobrolPassDto>) {
    Object.assign(this, partial);
  }
}

export class NgobrolTimeDto {
  usedSec!: number;
  remainingSec!: number;

  constructor(partial: Partial<NgobrolTimeDto>) {
    Object.assign(this, partial);
  }
}

export class NgobrolPauseDto extends NgobrolTimeDto {
  // How many times this talk can still be picked up, this pause included.
  resumesLeft!: number;

  constructor(partial: Partial<NgobrolPauseDto>) {
    super(partial);
    Object.assign(this, partial);
  }
}

export interface NgobrolCorrection {
  id: number;
  // The learner's words, as they are in the transcript.
  original: string;
  corrected: string;
  // Why, in Indonesian.
  explanation: string;
  category: MistakeCategory;
  rule?: CheatRuleId;
  // 'meaning': the mistake changes the meaning or is hard to understand.
  // Notes from before 2026-12-29 don't have it.
  importance?: 'meaning' | 'wrong' | 'small';
  // How many times this sentence was said in this talk.
  times: number;
}

export interface NgobrolNotes {
  // What the learner can already do, in Indonesian.
  summary: string;
  // The most important one first.
  corrections: NgobrolCorrection[];
  // One line that was right but sounds better another way.
  natural: { original: string; natural: string; explanation: string } | null;
}

// One finished talk in "Riwayat ngobrol".
export class NgobrolTalkDto {
  id!: string;
  topic!: string;
  level!: string;
  startedAt!: Date;
  usedSec!: number;
  turns!: number;
  // null = no notes yet.
  corrections!: number | null;
  // There are corrections "Buku kesalahanku" doesn't have yet.
  fresh!: boolean;

  constructor(partial: Partial<NgobrolTalkDto>) {
    Object.assign(this, partial);
  }
}

export class NgobrolNotesDto {
  // null = the AI could not make them now; ask again.
  notes!: NgobrolNotes | null;
  transcript!: NgobrolLineDto[];
  removed!: number[];

  constructor(partial: Partial<NgobrolNotesDto>) {
    Object.assign(this, partial);
  }
}
