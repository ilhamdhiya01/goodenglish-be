import type { Rubrik } from './rubrik-ielts';

// Turns the model's JSON into a result the app can trust: every score is on
// the rubric's scale, and the average and the marked changes are worked out
// here, not by the model.

export interface NilaiKriteria {
  id: string;
  band: number;
  catatan: string;
}

export interface Potongan {
  teks: string;
  berubah: boolean;
}

export interface ContohPerbaikan {
  kutipan: string;
  perbaikan: string;
  /** `perbaikan` cut into pieces; join them with a space. */
  potongan: Potongan[];
}

/** `nomor`: the question it was said in, from 1. */
export type ContohUcapan = ContohPerbaikan & { nomor: number };

const KUTIPAN_MAKS = 600;

export const TEKS = { type: 'string' };
const NOMOR = { type: 'integer' };

export const objek = (properties: object) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
});

export const skemaContoh = (speaking: boolean) =>
  objek({
    ...(speaking ? { nomor: NOMOR } : {}),
    kutipan: TEKS,
    perbaikan: TEKS,
  });

export const skemaNilai = (rubrik: Rubrik, speaking = false) => {
  // Evidence first, so the score follows from it.
  const kriteria = objek({
    bukti: TEKS,
    band: { type: 'string', enum: [...rubrik.skala] },
    catatan: TEKS,
  });
  return objek({
    ...(speaking ? { terdengar: { type: 'array', items: NOMOR } } : {}),
    kriteria: objek(
      Object.fromEntries(rubrik.kriteria.map(({ id }) => [id, kriteria])),
    ),
    contoh: skemaContoh(speaking),
  });
};

type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj =>
  v && typeof v === 'object' ? (v as Obj) : {};
export const teks = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The model's answer as an object, or null when it isn't JSON. */
export const bacaJson = (raw: string | undefined): Obj | null => {
  try {
    return obj(JSON.parse(raw ?? ''));
  } catch {
    return null;
  }
};

export interface ContohModel {
  nomor: number;
  kutipan: string;
  perbaikan: string;
}

export const bacaContoh = (v: unknown): ContohModel => {
  const c = obj(v);
  return {
    nomor: Number(c.nomor) || 0,
    kutipan: teks(c.kutipan),
    perbaikan: teks(c.perbaikan).replace(/\s+/g, ' '),
  };
};

export interface JawabanModel {
  kriteria: NilaiKriteria[];
  terdengar: number[];
  contoh: ContohModel;
}

/** null when a score or a note is missing or off the scale. A bad `contoh`
 * is not a reason to throw the scores away. */
export const bacaNilai = (
  raw: string | undefined,
  rubrik: Rubrik,
): JawabanModel | null => {
  const o = bacaJson(raw);
  if (!o) return null;
  const isi = obj(o.kriteria);
  const kriteria: NilaiKriteria[] = [];
  for (const { id } of rubrik.kriteria) {
    const k = obj(isi[id]);
    const catatan = teks(k.catatan);
    if (typeof k.band !== 'string' || !rubrik.skala.includes(k.band))
      return null;
    if (!catatan) return null;
    kriteria.push({ id, band: Number(k.band), catatan });
  }
  return {
    kriteria,
    terdengar: Array.isArray(o.terdengar)
      ? o.terdengar.filter((n): n is number => Number.isInteger(n))
      : [],
    contoh: bacaContoh(o.contoh),
  };
};

/** Plain average; the screen turns it into a range. */
export const rataRata = (kriteria: NilaiKriteria[]) =>
  kriteria.reduce((t, k) => t + k.band, 0) / kriteria.length;

/** Every criterion with the same band and note, for answers that never reach
 * the model. */
export const nilaiSama = (
  rubrik: Rubrik,
  band: number,
  catatan: string,
): NilaiKriteria[] => rubrik.kriteria.map(({ id }) => ({ id, band, catatan }));

/** Same rule as the app's: a word has at least one letter or digit. */
export const hitungKata = (s: string) =>
  s.split(/\s+/).filter((k) => /[\p{L}\d]/u.test(k)).length;

/** Which words of `perbaikan` are not in `kutipan`, by longest common
 * subsequence. */
export const tandaiPerubahan = (
  kutipan: string,
  perbaikan: string,
): Potongan[] => {
  const a = kutipan.split(/\s+/);
  const b = perbaikan.split(/\s+/);
  const sama = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      sama[i][j] =
        a[i] === b[j]
          ? sama[i + 1][j + 1] + 1
          : Math.max(sama[i + 1][j], sama[i][j + 1]);

  const out: Potongan[] = [];
  let i = 0;
  let j = 0;
  while (j < b.length) {
    const cocok = i < a.length && a[i] === b[j];
    if (!cocok && i < a.length && sama[i + 1][j] >= sama[i][j + 1]) {
      i++;
      continue;
    }
    const akhir = out.at(-1);
    if (akhir?.berubah === !cocok) akhir.teks += ` ${b[j]}`;
    else out.push({ teks: b[j], berubah: !cocok });
    if (cocok) i++;
    j++;
  }
  return out;
};

/** null when there is nothing to show: no quote, no change, or too long. */
export const buatContoh = (
  kutipan: string,
  perbaikan: string,
): ContohPerbaikan | null => {
  if (!kutipan || !perbaikan) return null;
  if (kutipan.length > KUTIPAN_MAKS || perbaikan.length > KUTIPAN_MAKS)
    return null;
  if (kutipan.replace(/\s+/g, ' ') === perbaikan) return null;
  return {
    kutipan,
    perbaikan,
    potongan: tandaiPerubahan(kutipan, perbaikan),
  };
};

/** For a written answer the quote must really be in it. */
export const contohTulisan = (c: ContohModel, jawaban: string) =>
  jawaban.includes(c.kutipan) ? buatContoh(c.kutipan, c.perbaikan) : null;

/** The quote can't be checked against the audio, only that it comes from one
 * of these questions (from 1). */
export const contohUcapan = (
  c: ContohModel,
  nomorBoleh: number[],
): ContohUcapan | null => {
  const hasil = nomorBoleh.includes(c.nomor)
    ? buatContoh(c.kutipan, c.perbaikan)
    : null;
  return hasil && { ...hasil, nomor: c.nomor };
};
