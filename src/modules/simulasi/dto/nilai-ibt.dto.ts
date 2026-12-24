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
  ValidateNested,
} from 'class-validator';
import type { ContohPerbaikan, ContohUcapan } from '../nilai';
import type { CatatanKriteria } from '../nilai-ibt';
import { JENIS_IBT, REKAMAN_MAKS_IBT, type JenisIbt } from '../rekaman';
import { TUGAS_IBT, type TugasIbt } from '../rubrik-ibt';
import { dariJson } from './dari-json';

// One Writing task. `jawaban` may be empty: that is scored as not attempted.
export class NilaiWritingIbtDto {
  @IsIn(TUGAS_IBT)
  tugas!: TugasIbt;

  // Everything the learner saw: the situation and the instructions, or the
  // professor's question and the classmates' posts.
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  soal!: string;

  @IsString()
  @MaxLength(10_000)
  jawaban!: string;
}

export class SoalSpeakingIbtDto {
  @IsIn(JENIS_IBT)
  jenis!: JenisIbt;

  // The sentence to repeat, or the interviewer's question.
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  teks!: string;

  // As measured by the app; 0 when there is no recording.
  @IsNumber()
  @Min(0)
  detik!: number;
}

export class NilaiSpeakingIbtDto {
  @Transform(({ value }) => dariJson(SoalSpeakingIbtDto, value))
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(REKAMAN_MAKS_IBT)
  @ValidateNested({ each: true })
  soal!: SoalSpeakingIbtDto[];
}

export class HasilWritingIbtDto {
  /** One whole score from 0 to 5. */
  nilai!: number;
  kriteria!: CatatanKriteria[];
  contoh!: ContohPerbaikan | null;
  jumlahKata!: number;

  constructor(o: HasilWritingIbtDto) {
    Object.assign(this, o);
  }
}

export class HasilSpeakingIbtDto {
  /** Every question sent, in order; `nilai` is a whole score from 0 to 5. */
  soal!: { nomor: number; nilai: number }[];
  kriteria!: CatatanKriteria[];
  contoh!: ContohUcapan | null;

  constructor(o: HasilSpeakingIbtDto) {
    Object.assign(this, o);
  }
}
