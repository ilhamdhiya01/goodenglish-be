import { plainToInstance, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { ContohPerbaikan, NilaiKriteria } from '../nilai';
import { REKAMAN_MAKS, type PartSpeaking } from '../rekaman';
import { TUGAS_WRITING, type TugasWriting } from '../rubrik-ielts';

// One Writing task. `jawaban` may be empty: that is scored as not attempted.
export class NilaiWritingDto {
  @IsIn(TUGAS_WRITING)
  tugas!: TugasWriting;

  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  soal!: string;

  // The chart as text; Academic Task 1 can't be checked without it.
  @ValidateIf((o: NilaiWritingDto) => o.tugas === 'task1-academic')
  @IsString()
  @IsNotEmpty()
  @MaxLength(6000)
  data?: string;

  @IsString()
  @MaxLength(10_000)
  jawaban!: string;
}

export class SoalSpeakingDto {
  @IsIn([1, 2, 3])
  part!: PartSpeaking;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  pertanyaan!: string;

  // As measured by the app; 0 when there is no recording.
  @IsNumber()
  @Min(0)
  detik!: number;
}

// Multipart, so the questions arrive as JSON text. Text that isn't JSON is
// left as it is and fails @IsArray.
const dariJson = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return plainToInstance(SoalSpeakingDto, JSON.parse(value) as object[]);
  } catch {
    return value;
  }
};

export class NilaiSpeakingDto {
  @Transform(({ value }) => dariJson(value))
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(REKAMAN_MAKS)
  @ValidateNested({ each: true })
  soal!: SoalSpeakingDto[];
}

export class HasilWritingDto {
  /** Average of the four, not rounded. */
  band!: number;
  kriteria!: NilaiKriteria[];
  contoh!: ContohPerbaikan | null;
  jumlahKata!: number;

  constructor(o: HasilWritingDto) {
    Object.assign(this, o);
  }
}

export class HasilSpeakingDto {
  /** Average of the four, not rounded. */
  band!: number;
  kriteria!: NilaiKriteria[];
  /** `nomor`: the question it was said in, from 1. */
  contoh!: (ContohPerbaikan & { nomor: number }) | null;

  constructor(o: HasilSpeakingDto) {
    Object.assign(this, o);
  }
}
