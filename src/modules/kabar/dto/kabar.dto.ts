import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** Pages a message can open; each is also the page's path. */
export const KABAR_TARGETS = ['plan', 'ngobrol', 'review', 'vocab'] as const;
export type KabarTarget = (typeof KABAR_TARGETS)[number];

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class PostKabarDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  title!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  body!: string;

  @IsIn(KABAR_TARGETS)
  target!: KabarTarget;

  /** One token's id; left out or null = all learners. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  to?: string | null;
}

export class PutKabarSayaDto {
  @IsBoolean()
  closed!: boolean;
}

/** The message a learner sees in Gegi's bubble. */
export class KabarSayaDto {
  id!: string;
  title!: string;
  body!: string;
  target!: KabarTarget;
}

export class KabarOrangDto {
  id!: string;
  label!: string;
  admin!: boolean;
  /** Devices that allow notifications. */
  devices!: number;
}

export class KabarTerkirimDto extends KabarSayaDto {
  toLabel!: string | null;
  createdAt!: Date;
  pushSent!: number;
  pushFailed!: number;
  recipients!: number;
  seen!: number;
  removed!: boolean;
}

export class KabarAdminDto {
  people!: KabarOrangDto[];
  sent!: KabarTerkirimDto[];
}
