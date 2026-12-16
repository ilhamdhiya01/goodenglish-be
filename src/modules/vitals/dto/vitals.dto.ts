import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export const VITAL_NAMES = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;
const NETS = ['slow-2g', '2g', '3g', '4g'] as const;

export class VitalDto {
  @IsIn(VITAL_NAMES)
  name!: (typeof VITAL_NAMES)[number];

  // Milliseconds (CLS unitless); a minute caps a broken measurement.
  @IsNumber()
  @Min(0)
  @Max(60_000)
  value!: number;
}

// One page view: its metrics and the device they were measured on.
export class PostVitalsDto {
  @Matches(/^\/[a-z0-9/_-]{0,59}$/, { message: 'vitals_bad_path' })
  path!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(64)
  memory?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(256)
  cores?: number;

  @IsOptional()
  @IsIn(NETS)
  net?: (typeof NETS)[number];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(VITAL_NAMES.length)
  @ValidateNested({ each: true })
  @Type(() => VitalDto)
  metrics!: VitalDto[];
}
