import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/types/access-context';
import type { UploadedAudio } from '../stt/stt.service';
import {
  HasilSpeakingDto,
  HasilWritingDto,
  NilaiSpeakingDto,
  NilaiWritingDto,
} from './dto/nilai-ielts.dto';
import {
  bagianSoal,
  blok,
  infoKata,
  PENUTUP_TULISAN,
  PENUTUP_UCAPAN,
} from './instruksi';
import {
  bacaNilai,
  contohTulisan,
  contohUcapan,
  hitungKata,
  nilaiSama,
  rataRata,
  skemaNilai,
} from './nilai';
import { Penilai, SPEAKING_TIMEOUT_MS, WRITING_TIMEOUT_MS } from './penilai';
import { DETIK_MAKS, periksaRekaman, SOAL_MAKS } from './rekaman';
import {
  INSTRUKSI_SPEAKING,
  instruksiWriting,
  MIN_KATA,
  RUBRIK_SPEAKING,
  RUBRIK_WRITING,
} from './rubrik-ielts';

// The official descriptors put answers this short at band 1.
const KATA_BAND_1 = 20;

// Simulasi IELTS: one Writing task, or one whole Speaking test, per call.
@Injectable()
export class NilaiIeltsService extends Penilai {
  async writing(
    access: AccessContext,
    dto: NilaiWritingDto,
  ): Promise<HasilWritingDto> {
    this.assertMenu(access);
    const rubrik = RUBRIK_WRITING[dto.tugas];
    const jumlahKata = hitungKata(dto.jawaban);
    if (jumlahKata <= KATA_BAND_1) {
      const kriteria = jumlahKata
        ? nilaiSama(
            rubrik,
            1,
            `Jawabannya hanya ${jumlahKata} kata. Menurut kriteria IELTS, jawaban sampai ${KATA_BAND_1} kata mendapat band 1.`,
          )
        : nilaiSama(rubrik, 0, 'Soal ini tidak dijawab.');
      return new HasilWritingDto({
        band: rataRata(kriteria),
        kriteria,
        contoh: null,
        jumlahKata,
      });
    }

    const teks = [
      blok('soal', dto.soal),
      ...(dto.tugas === 'task1-academic'
        ? [blok('data_grafik', dto.data ?? '')]
        : []),
      infoKata(jumlahKata, MIN_KATA[dto.tugas]),
      blok('jawaban_pelajar', dto.jawaban),
      PENUTUP_TULISAN,
    ].join('\n\n');

    const { kriteria, contoh } = await this.tanya(
      access,
      instruksiWriting(dto.tugas),
      [{ text: teks }],
      skemaNilai(rubrik),
      WRITING_TIMEOUT_MS,
      (raw) => bacaNilai(raw, rubrik),
    );
    return new HasilWritingDto({
      band: rataRata(kriteria),
      kriteria,
      contoh: contohTulisan(contoh, dto.jawaban),
      jumlahKata,
    });
  }

  /** `files`: by question number, from 1; a question without one was not
   * answered. */
  async speaking(
    access: AccessContext,
    dto: NilaiSpeakingDto,
    files: Map<number, UploadedAudio>,
  ): Promise<HasilSpeakingDto> {
    this.assertMenu(access);
    const rekaman = periksaRekaman(
      dto.soal.map(({ part, detik }) => ({ jenis: part, detik })),
      { detik: DETIK_MAKS, soal: SOAL_MAKS },
      files,
    );
    if (!rekaman.some(Boolean)) return this.tidakBicara();

    const { kriteria, contoh, terdengar } = await this.tanya(
      access,
      INSTRUKSI_SPEAKING,
      [
        ...dto.soal.flatMap((s, i) =>
          bagianSoal(
            `Pertanyaan ${i + 1} (Part ${s.part})\n${blok('pertanyaan', s.pertanyaan)}`,
            s.detik,
            DETIK_MAKS[s.part],
            rekaman[i],
          ),
        ),
        { text: PENUTUP_UCAPAN },
      ],
      skemaNilai(RUBRIK_SPEAKING, true),
      SPEAKING_TIMEOUT_MS,
      (raw) => {
        const hasil = bacaNilai(raw, RUBRIK_SPEAKING);
        // "Heard nothing" and a score contradict each other.
        return hasil && !hasil.terdengar.length && rataRata(hasil.kriteria) > 0
          ? null
          : hasil;
      },
    );
    if (!terdengar.length) return this.tidakBicara();
    return new HasilSpeakingDto({
      band: rataRata(kriteria),
      kriteria,
      contoh: contohUcapan(
        contoh,
        terdengar.filter((n) => rekaman[n - 1]),
      ),
    });
  }

  private tidakBicara(): HasilSpeakingDto {
    const kriteria = nilaiSama(
      RUBRIK_SPEAKING,
      0,
      'Tidak ada jawaban yang terdengar di rekaman.',
    );
    return new HasilSpeakingDto({ band: 0, kriteria, contoh: null });
  }
}
