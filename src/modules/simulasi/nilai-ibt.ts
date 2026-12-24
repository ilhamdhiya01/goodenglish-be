import {
  bacaContoh,
  bacaJson,
  obj,
  objek,
  skemaContoh,
  teks,
  TEKS,
  type ContohModel,
} from './nilai';
import { SKALA_IBT, type KriteriaIbt } from './rubrik-ibt';

// Turns the model's JSON into TOEFL iBT results: whole scores from 0 to 5, and
// exactly one for every question that was asked.

export interface CatatanKriteria {
  id: string;
  catatan: string;
}

const NILAI = { type: 'string', enum: [...SKALA_IBT] };

const skemaKriteria = (kriteria: readonly KriteriaIbt[]) =>
  objek(
    Object.fromEntries(
      kriteria.map(({ id }) => [id, objek({ bukti: TEKS, catatan: TEKS })]),
    ),
  );

// Evidence first in both, so the score follows from it.
export const skemaWritingIbt = (kriteria: readonly KriteriaIbt[]) =>
  objek({
    kriteria: skemaKriteria(kriteria),
    nilai: NILAI,
    contoh: skemaContoh(false),
  });

/** `nomor`: the questions with a recording. Each is a required key, so the
 * model can't skip or repeat one. */
export const skemaSpeakingIbt = (
  kriteria: readonly KriteriaIbt[],
  nomor: number[],
) =>
  objek({
    soal: objek(
      Object.fromEntries(
        nomor.map((n) => [
          `soal${n}`,
          objek({ bukti: TEKS, terdengar: { type: 'boolean' }, nilai: NILAI }),
        ]),
      ),
    ),
    kriteria: skemaKriteria(kriteria),
    contoh: skemaContoh(true),
  });

const bacaSkor = (v: unknown): number | null =>
  (SKALA_IBT as readonly unknown[]).includes(v) ? Number(v) : null;

const bacaKriteria = (
  v: unknown,
  kriteria: readonly KriteriaIbt[],
): CatatanKriteria[] | null => {
  const isi = obj(v);
  const hasil = kriteria.map(({ id }) => ({
    id,
    catatan: teks(obj(isi[id]).catatan),
  }));
  return hasil.every((k) => k.catatan) ? hasil : null;
};

export interface JawabanWritingIbt {
  nilai: number;
  kriteria: CatatanKriteria[];
  contoh: ContohModel;
}

/** null when the score is off the scale or a note is missing. */
export const bacaWritingIbt = (
  raw: string | undefined,
  kriteria: readonly KriteriaIbt[],
): JawabanWritingIbt | null => {
  const o = bacaJson(raw);
  const nilai = bacaSkor(o?.nilai);
  const catatan = bacaKriteria(o?.kriteria, kriteria);
  if (nilai === null || !catatan) return null;
  return { nilai, kriteria: catatan, contoh: bacaContoh(o?.contoh) };
};

export interface JawabanSpeakingIbt {
  /** Score per question number, only for those with speech. */
  nilai: Map<number, number>;
  kriteria: CatatanKriteria[];
  contoh: ContohModel;
}

/** null when the questions are not exactly the ones asked, a score is off the
 * scale, or a note is missing. */
export const bacaSpeakingIbt = (
  raw: string | undefined,
  kriteria: readonly KriteriaIbt[],
  nomor: number[],
): JawabanSpeakingIbt | null => {
  const o = bacaJson(raw);
  const soal = obj(o?.soal);
  const catatan = bacaKriteria(o?.kriteria, kriteria);
  if (!catatan || Object.keys(soal).length !== nomor.length) return null;
  const nilai = new Map<number, number>();
  let adaNilai = false;
  for (const n of nomor) {
    const s = obj(soal[`soal${n}`]);
    const skor = bacaSkor(s.nilai);
    if (skor === null || typeof s.terdengar !== 'boolean') return null;
    if (s.terdengar) nilai.set(n, skor);
    adaNilai ||= skor > 0;
  }
  // "Heard nothing" and a score contradict each other.
  if (!nilai.size && adaNilai) return null;
  return { nilai, kriteria: catatan, contoh: bacaContoh(o?.contoh) };
};
