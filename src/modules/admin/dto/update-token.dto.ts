import {
  IsBoolean,
  IsTimeZone,
  IsArray,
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
import {
  AI_DAILY_LIMIT_MAX,
  NGOBROL_WEEKLY_LIMIT_MAX,
  ROLEPLAY_DAILY_LIMIT_MAX,
} from './create-token.dto';

// Every field optional; `expiresAt: null` explicitly removes the expiry and
// `aiDailyLimit: null` / `roleplayDailyLimit: null` make Tanya AI / Main
// peran unlimited.
export class UpdateTokenDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsIn(ROLE_WIRE_VALUES)
  role?: RoleWire;

  @IsOptional()
  @IsArray()
  @IsIn(MENU_WIRE_VALUES, { each: true })
  menus?: MenuWire[];

  @IsOptional()
  @IsArray()
  @IsIn(LEVEL_WIRE_VALUES, { each: true })
  levels?: LevelWire[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  maxDevices?: number;

  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsDateString()
  expiresAt?: string | null;

  // null = unlimited.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(AI_DAILY_LIMIT_MAX)
  aiDailyLimit?: number | null;

  // null = unlimited.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(ROLEPLAY_DAILY_LIMIT_MAX)
  roleplayDailyLimit?: number | null;

  // null = unlimited.
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(NGOBROL_WEEKLY_LIMIT_MAX)
  ngobrolWeeklyLimit?: number | null;

  @IsOptional()
  @IsBoolean()
  requireExam?: boolean;

  // IANA time zone of the learning day; omitted = Asia/Jakarta on create.
  @IsOptional()
  @IsTimeZone()
  timeZone?: string;
}
