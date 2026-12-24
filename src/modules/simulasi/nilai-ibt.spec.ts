import {
  bacaSpeakingIbt,
  bacaWritingIbt,
  skemaSpeakingIbt,
  skemaWritingIbt,
} from './nilai-ibt';
import {
  instruksiWritingIbt,
  KRITERIA_SPEAKING_IBT,
  KRITERIA_WRITING_IBT,
} from './rubrik-ibt';

const catatan = (ids: readonly { id: string }[]) =>
  Object.fromEntries(
    ids.map(({ id }) => [id, { bukti: 'x', catatan: `Catatan ${id}.` }]),
  );
const EMAIL = KRITERIA_WRITING_IBT.email;

describe('bacaWritingIbt', () => {
  const jawaban = (ubah: object = {}) =>
    JSON.stringify({
      kriteria: catatan(EMAIL),
      nilai: '4',
      contoh: { kutipan: 'a', perbaikan: 'b' },
      ...ubah,
    });

  it('reads one score and four notes in order, without the evidence', () => {
    expect(bacaWritingIbt(jawaban(), EMAIL)).toEqual({
      nilai: 4,
      kriteria: ['isi', 'variasi', 'kesopanan', 'grammar'].map((id) => ({
        id,
        catatan: `Catatan ${id}.`,
      })),
      contoh: { nomor: 0, kutipan: 'a', perbaikan: 'b' },
    });
    expect(bacaWritingIbt(jawaban({ nilai: '0' }), EMAIL)?.nilai).toBe(0);
  });

  it.each([
    ['not JSON', 'nope'],
    ['cut off', jawaban().slice(0, 60)],
    ['empty', undefined],
    ['null', 'null'],
    ['a score above 5', jawaban({ nilai: '6' })],
    ['a score below 0', jawaban({ nilai: '-1' })],
    ['a half score', jawaban({ nilai: '3.5' })],
    ['no score', jawaban({ nilai: undefined })],
    [
      'a missing note',
      jawaban({ kriteria: { ...catatan(EMAIL), grammar: { catatan: ' ' } } }),
    ],
    [
      "the other task's criteria",
      jawaban({ kriteria: catatan(KRITERIA_WRITING_IBT.discussion) }),
    ],
  ])('refuses %s', (_, raw) => {
    expect(bacaWritingIbt(raw, EMAIL)).toBeNull();
  });
});

describe('bacaSpeakingIbt', () => {
  const s = (nilai: string, terdengar: unknown = true) => ({
    bukti: 'x',
    terdengar,
    nilai,
  });
  const baca = (soal: object, nomor = [1, 3]) =>
    bacaSpeakingIbt(
      JSON.stringify({ soal, kriteria: catatan(KRITERIA_SPEAKING_IBT) }),
      KRITERIA_SPEAKING_IBT,
      nomor,
    );

  it('keeps only the scores of questions with speech', () => {
    const hasil = baca({ soal1: s('5'), soal3: s('2', false) });
    expect([...hasil!.nilai]).toEqual([[1, 5]]);
    expect(hasil!.contoh.nomor).toBe(0);
    expect(baca({ soal1: s('0', false), soal3: s('0', false) })?.nilai).toEqual(
      new Map(),
    );
  });

  it.each([
    ['a question left out', { soal1: s('5') }],
    ['a question too many', { soal1: s('5'), soal2: s('4'), soal3: s('3') }],
    ['another question', { soal1: s('5'), soal2: s('4') }],
    ['a score off the scale', { soal1: s('5'), soal3: s('6') }],
    ['a half score', { soal1: s('5'), soal3: s('2.5') }],
    ['no word on whether it was heard', { soal1: s('5'), soal3: s('2', 'ya') }],
    [
      'a score while nothing was heard',
      { soal1: s('3', false), soal3: s('0', false) },
    ],
  ])('refuses %s', (_, soal) => {
    expect(baca(soal)).toBeNull();
  });
});

describe('skema iBT', () => {
  it('asks for all the evidence before the one Writing score', () => {
    const skema = skemaWritingIbt(EMAIL);
    expect(skema.required).toEqual(['kriteria', 'nilai', 'contoh']);
    expect(JSON.stringify(skema)).toContain('["0","1","2","3","4","5"]');
  });

  it('requires exactly the recorded questions', () => {
    const { properties } = skemaSpeakingIbt(KRITERIA_SPEAKING_IBT, [2, 11]) as {
      properties: { soal: { required: string[]; properties: object } };
    };
    expect(properties.soal.required).toEqual(['soal2', 'soal11']);
    expect(JSON.stringify(properties.soal.properties)).toMatch(
      /"bukti".*"terdengar".*"nilai"/,
    );
  });
});

it('gives each Writing task its own criteria and rubric', () => {
  const email = instruksiWritingIbt('email');
  const discussion = instruksiWritingIbt('discussion');
  expect(email).toContain('- kesopanan (Kesopanan dan format)');
  expect(email).not.toContain('sumbangan');
  expect(discussion).toContain('- sumbangan (Sumbangan ke diskusi)');
  expect(discussion).toContain('di bawah 100 kata tidak otomatis');
});
