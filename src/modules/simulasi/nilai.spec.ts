import {
  bacaNilai,
  buatContoh,
  hitungKata,
  skemaNilai,
  tandaiPerubahan,
} from './nilai';
import { RUBRIK_SPEAKING, RUBRIK_WRITING } from './rubrik-ielts';

const rubrik = RUBRIK_WRITING.task2;
const jawaban = (ubah: Record<string, unknown> = {}) =>
  JSON.stringify({
    kriteria: {
      ...Object.fromEntries(
        rubrik.kriteria.map((k) => [
          k.id,
          { bukti: 'x', band: '6.5', catatan: `Catatan ${k.id}.` },
        ]),
      ),
      ...ubah,
    },
    contoh: { kutipan: 'a', perbaikan: 'b' },
  });

describe('bacaNilai', () => {
  it('reads the four criteria in the official order, without the evidence', () => {
    expect(bacaNilai(jawaban(), rubrik)?.kriteria).toEqual(
      ['task-response', 'coherence', 'lexical', 'grammar'].map((id) => ({
        id,
        band: 6.5,
        catatan: `Catatan ${id}.`,
      })),
    );
  });

  it.each([
    ['not JSON', 'nope'],
    ['cut off', jawaban().slice(0, 80)],
    ['empty', undefined],
    ['null', 'null'],
    ['a missing criterion', jawaban({ grammar: undefined })],
    [
      'a band off the scale',
      jawaban({ grammar: { band: '9.5', catatan: 'x' } }),
    ],
    [
      'a band between steps',
      jawaban({ grammar: { band: '6.3', catatan: 'x' } }),
    ],
    ['no note', jawaban({ grammar: { band: '6', catatan: ' ' } })],
  ])('refuses %s', (_, raw) => {
    expect(bacaNilai(raw, rubrik)).toBeNull();
  });

  it('keeps the scores when only the example is broken', () => {
    const o = JSON.parse(jawaban()) as Record<string, unknown>;
    o.contoh = 'x';
    const hasil = bacaNilai(JSON.stringify(o), rubrik);
    expect(hasil?.kriteria).toHaveLength(4);
    expect(hasil?.contoh).toEqual({ nomor: 0, kutipan: '', perbaikan: '' });
  });
});

describe('skemaNilai', () => {
  it('asks for evidence before the band, on the 0–9 half-band scale', () => {
    const s = JSON.stringify(skemaNilai(rubrik));
    expect(s.indexOf('"bukti"')).toBeLessThan(s.indexOf('"band"'));
    expect(s).toContain('"0","0.5","1"');
    expect(s).toContain('"8.5","9"]');
  });

  it('asks which recordings have speech only for Speaking', () => {
    expect(skemaNilai(rubrik).required).toEqual(['kriteria', 'contoh']);
    expect(skemaNilai(RUBRIK_SPEAKING, true).required).toEqual([
      'terdengar',
      'kriteria',
      'contoh',
    ]);
  });
});

describe('buatContoh', () => {
  it('marks the words that changed', () => {
    const kutipan =
      'In 1995, more than half of commuters took the bus, compared with only 22 percent who went by train.';
    const perbaikan =
      'In 1995, more than half of commuters took the bus, while only 22 percent went by train.';
    const potongan = tandaiPerubahan(kutipan, perbaikan);
    expect(potongan).toEqual([
      {
        teks: 'In 1995, more than half of commuters took the bus,',
        berubah: false,
      },
      { teks: 'while', berubah: true },
      { teks: 'only 22 percent went by train.', berubah: false },
    ]);
    expect(potongan.map((p) => p.teks).join(' ')).toBe(perbaikan);
  });

  it('marks everything when nothing is shared', () => {
    expect(tandaiPerubahan('a b', 'c d e')).toEqual([
      { teks: 'c d e', berubah: true },
    ]);
  });

  it('is null without a quote, a change, or when it is too long', () => {
    expect(buatContoh('', 'a')).toBeNull();
    expect(buatContoh('a', '')).toBeNull();
    expect(buatContoh('a  b', 'a b')).toBeNull();
    expect(buatContoh('a '.repeat(400), 'b')).toBeNull();
  });
});

it('hitungKata counts like the app: a word has a letter or digit', () => {
  expect(hitungKata('')).toBe(0);
  expect(hitungKata(' \n — ')).toBe(0);
  expect(hitungKata("It's 22 percent - a well-known fact.")).toBe(6);
});
