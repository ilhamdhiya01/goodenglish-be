import { Transform } from 'class-transformer';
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
import type { ContohPerbaikan, ContohUcapan, NilaiKriteria } from '../nilai';
import { REKAMAN_MAKS, type PartSpeaking } from '../rekaman';
import { TUGAS_WRITING, type TugasWriting } from '../rubrik-ielts';
import { dariJson } from './dari-json';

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

export class NilaiSpeakingDto {
  @Transform(({ value }) => dariJson(SoalSpeakingDto, value))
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
  contoh!: ContohUcapan | null;

  constructor(o: HasilSpeakingDto) {
    Object.assign(this, o);
  }
}
