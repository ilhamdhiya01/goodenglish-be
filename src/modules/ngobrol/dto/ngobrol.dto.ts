import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
} from '../../../common/token/access-enums';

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

  // Google's `sessionResumptionUpdate.newHandle`: the AI remembers the talk.
  // Without it (the talk dropped before the first one came) it starts afresh.
  @IsOptional()
  @IsString()
  @Matches(/^[\w./+=-]{1,512}$/)
  handle?: string;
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
  // false = from the quick model: ask again once the learner is done.
  final!: boolean;

  constructor(partial: Partial<NgobrolTextDto>) {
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
