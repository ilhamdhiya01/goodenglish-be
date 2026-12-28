import {
  IsArray,
  IsBoolean,
  IsTimeZone,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  LEVEL_WIRE_VALUES,
  type LevelWire,
  MENU_WIRE_VALUES,
  type MenuWire,
  ROLE_WIRE_VALUES,
  type RoleWire,
} from '../../../common/token/access-enums';

// Upper bound for a finite per-token AI limit (null means unlimited).
export const AI_DAILY_LIMIT_MAX = 10000;
// Same for "Main peran" sessions per day.
export const ROLEPLAY_DAILY_LIMIT_MAX = 100;
export const ROLEPLAY_DAILY_LIMIT_DEFAULT = 3;
// "Ngobrol Live" talks per week.
export const NGOBROL_WEEKLY_LIMIT_MAX = 100;

export class CreateTokenDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label!: string;

  @IsOptional()
  @IsIn(ROLE_WIRE_VALUES)
  role?: RoleWire;

  @IsArray()
  @IsIn(MENU_WIRE_VALUES, { each: true })
  menus!: MenuWire[];

  @IsArray()
  @IsIn(LEVEL_WIRE_VALUES, { each: true })
  levels!: LevelWire[];

  @IsInt()
  @Min(1)
  @Max(20)
  maxDevices!: number;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  // "Tanya AI" questions per day. null = unlimited; omitted = AI_DAILY_LIMIT.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(AI_DAILY_LIMIT_MAX)
  aiDailyLimit?: number | null;

  // "Main peran" sessions per day. null = unlimited; omitted = 3.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(ROLEPLAY_DAILY_LIMIT_MAX)
  roleplayDailyLimit?: number | null;

  // "Ngobrol Live" talks per week. null = unlimited; omitted = 3.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(NGOBROL_WEEKLY_LIMIT_MAX)
  ngobrolWeeklyLimit?: number | null;

  // "Wajib lulus ujian untuk naik level"; omitted = off.
  @IsOptional()
  @IsBoolean()
  requireExam?: boolean;

  // IANA time zone of the learning day; omitted = Asia/Jakarta on create.
  @IsOptional()
  @IsTimeZone()
  timeZone?: string;
}
