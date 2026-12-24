import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/types/access-context';
import type { UploadedAudio } from '../stt/stt.service';
import {
  HasilSpeakingIbtDto,
  HasilWritingIbtDto,
  NilaiSpeakingIbtDto,
  NilaiWritingIbtDto,
} from './dto/nilai-ibt.dto';
import { bagianSoal, blok, PENUTUP_TULISAN, PENUTUP_UCAPAN } from './instruksi';
import { contohTulisan, contohUcapan, hitungKata } from './nilai';
import {
  bacaSpeakingIbt,
  bacaWritingIbt,
  skemaSpeakingIbt,
  skemaWritingIbt,
  type JawabanSpeakingIbt,
} from './nilai-ibt';
import { Penilai, SPEAKING_TIMEOUT_MS, WRITING_TIMEOUT_MS } from './penilai';
import { BATAS_IBT, periksaRekaman } from './rekaman';
import {
  infoKataIbt,
  INSTRUKSI_SPEAKING_IBT,
  instruksiWritingIbt,
  KRITERIA_SPEAKING_IBT,
  KRITERIA_WRITING_IBT,
} from './rubrik-ibt';

// Simulasi TOEFL iBT: one Writing task, or one whole Speaking test, per call.
@Injectable()
export class NilaiIbtService extends Penilai {
  async writing(
    access: AccessContext,
    dto: NilaiWritingIbtDto,
  ): Promise<HasilWritingIbtDto> {
    this.assertMenu(access);
    const kriteria = KRITERIA_WRITING_IBT[dto.tugas];
    const jumlahKata = hitungKata(dto.jawaban);
    if (!jumlahKata)
      return new HasilWritingIbtDto({
        nilai: 0,
        kriteria: kriteria.map(({ id }) => ({
          id,
          catatan: 'Soal ini tidak dijawab.',
        })),
        contoh: null,
        jumlahKata,
      });

    const teks = [
      blok('soal', dto.soal),
      infoKataIbt(dto.tugas, jumlahKata),
      blok('jawaban_pelajar', dto.jawaban),
      PENUTUP_TULISAN,
    ].join('\n\n');
    const hasil = await this.tanya(
      access,
      instruksiWritingIbt(dto.tugas),
      [{ text: teks }],
      skemaWritingIbt(kriteria),
      WRITING_TIMEOUT_MS,
      (raw) => bacaWritingIbt(raw, kriteria),
    );
    return new HasilWritingIbtDto({
      ...hasil,
      contoh: contohTulisan(hasil.contoh, dto.jawaban),
      jumlahKata,
    });
  }

  /** `files`: by question number, from 1; a question without one was not
   * answered. */
  async speaking(
    access: AccessContext,
    dto: NilaiSpeakingIbtDto,
    files: Map<number, UploadedAudio>,
  ): Promise<HasilSpeakingIbtDto> {
    this.assertMenu(access);
    const rekaman = periksaRekaman(dto.soal, BATAS_IBT, files);
    const nomor = rekaman.flatMap((r, i) => (r ? [i + 1] : []));
    if (!nomor.length) return this.hasilSpeaking(dto, null);

    const jawaban = await this.tanya(
      access,
      INSTRUKSI_SPEAKING_IBT,
      [
        ...dto.soal.flatMap((s, i) =>
          bagianSoal(
            s.jenis === 'ulang'
              ? `Soal ${i + 1} (Listen and Repeat)\n${blok('soal', s.teks)}`
              : `Soal ${i + 1} (Interview)\n${blok('pertanyaan', s.teks)}`,
            s.detik,
            BATAS_IBT.detik[s.jenis],
            rekaman[i],
          ),
        ),
        { text: PENUTUP_UCAPAN },
      ],
      skemaSpeakingIbt(KRITERIA_SPEAKING_IBT, nomor),
      SPEAKING_TIMEOUT_MS,
      (raw) => bacaSpeakingIbt(raw, KRITERIA_SPEAKING_IBT, nomor),
    );
    return this.hasilSpeaking(dto, jawaban);
  }

  // A question without speech is 0, and a criterion without any question to
  // judge it from gets our own note, whatever the model wrote.
  private hasilSpeaking(
    dto: NilaiSpeakingIbtDto,
    jawaban: JawabanSpeakingIbt | null,
  ): HasilSpeakingIbtDto {
    const terdengar = [...(jawaban?.nilai.keys() ?? [])];
    const dari = (jenis?: string) =>
      terdengar.filter((n) => !jenis || dto.soal[n - 1].jenis === jenis);
    return new HasilSpeakingIbtDto({
      soal: dto.soal.map((_, i) => ({
        nomor: i + 1,
        nilai: jawaban?.nilai.get(i + 1) ?? 0,
      })),
      kriteria: KRITERIA_SPEAKING_IBT.map((k, i) => ({
        id: k.id,
        catatan:
          jawaban && dari(k.dari).length
            ? jawaban.kriteria[i].catatan
            : k.kosong,
      })),
      contoh: jawaban && contohUcapan(jawaban.contoh, dari('wawancara')),
    });
  }
}
