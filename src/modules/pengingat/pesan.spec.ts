import { pesanPengingat } from './pesan';

const T = 20811; // a Wednesday
const done = { v2: true, s: true, ulang: true };
const started = { v2: true, s: false, ulang: true };
const opened = { v2: true, s: false, ulang: false };
const run = (from: number, to: number) =>
  Object.fromEntries(
    Array.from({ length: to - from + 1 }, (_, i) => [from + i, done]),
  );
const at = (days: Record<string, unknown>, mulai = T - 100) =>
  pesanPengingat(days, T, mulai);

describe('pesanPengingat', () => {
  it('says nothing once the day counts', () => {
    expect(at(run(T - 3, T))).toBeNull();
  });

  it('names the streak at stake', () => {
    expect(at(run(T - 12, T - 1))).toEqual({
      title: 'Streak 12 harimu belum aman hari ini',
      body: 'Mulai dari satu langkah dulu, yuk.',
    });
  });

  it('a started day: carry on; an opened day is not a started one', () => {
    const days = run(T - 2, T - 1);
    expect(at({ ...days, [T]: started })?.body).toContain('Tinggal lanjut');
    expect(at({ ...days, [T]: opened })?.body).toContain('Mulai dari satu');
  });

  it('away: days 1–3, a goodbye on day 7, silent otherwise', () => {
    const titles = Array.from(
      { length: 10 },
      (_, i) => at(run(T - 20, T - 1 - i))?.title ?? null,
    );
    const ask = 'Belajar sebentar, yuk';
    expect(titles).toEqual([
      'Streak 20 harimu belum aman hari ini',
      ask,
      ask,
      null,
      null,
      null,
      'Gegi berhenti ngingetin dulu, ya',
      null,
      null,
      null,
    ]);
  });

  it('counts from the day it was turned on after a long break', () => {
    expect(at(run(T - 40, T - 30), T - 1)?.title).toBe('Belajar sebentar, yuk');
    expect(at({}, T)?.title).toBe('Belajar sebentar, yuk');
    expect(at({}, T - 5)).toBeNull();
  });
});
