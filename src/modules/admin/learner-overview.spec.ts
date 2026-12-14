import { dayCounts, learnerRow, mondayOf, streakOf } from './learner-overview';

// 2026-11-18 is a Wednesday.
const WED = Math.floor(Date.UTC(2026, 10, 18, 12) / 86_400_000);
const full = { b1: true, b2: true, b3: true };

describe('learner overview', () => {
  it('knows the week and the weekend', () => {
    expect(new Date(mondayOf(WED) * 86400000).toISOString().slice(0, 10)).toBe(
      '2026-11-16',
    );
  });

  it('counts the streak like the app (weekend ≥ 1 block, weekday ≥ 3)', () => {
    const days: Record<string, object> = {
      [WED - 1]: full, // Tue
      [WED - 2]: full, // Mon
      [WED - 3]: { b1: true }, // Sun
      [WED - 4]: { b2: true }, // Sat
      [WED - 5]: { b1: true }, // Fri: not enough
    };
    expect(streakOf(days, WED)).toBe(4); // today not done yet
    expect(streakOf({ ...days, [WED]: full }, WED)).toBe(5);
    expect(streakOf({}, WED)).toBe(0);
  });

  it('sums minutes (7 days), words this week, retention (28 days)', () => {
    const r = learnerRow(
      {
        LEVEL: 'inter',
        PLAN: { days: { [WED - 1]: full }, tujuan: 'kerja' },
        ACTIVITY: {
          days: {
            [WED]: { m: { vocab: 600, review: 300 }, r: 10, g: 8, l: 5 },
            [WED - 3]: { m: { grammar: 120 }, l: 4 }, // Sunday: last week
            [WED - 6]: { m: { reading: 60 } },
            [WED - 7]: { m: { reading: 6000 }, r: 10, g: 2 }, // 8 days ago
            [WED - 40]: { r: 100, g: 0 }, // older than 28 days
          },
        },
      },
      WED,
    );
    expect(r).toEqual({
      lastActivityDay: WED,
      streak: 1,
      minutes7d: 18, // (600 + 300 + 120 + 60) / 60
      wordsThisWeek: 5,
      retention: 50, // (8 + 2) / (10 + 10)
      reviews28d: 20,
      level: 'inter',
      tujuan: 'kerja',
    });
  });

  it('copes with missing or broken docs', () => {
    expect(learnerRow({ PLAN: { tujuan: 'ujian' } }, WED).tujuan).toBeNull(); // unknown goal id
    expect(learnerRow({ ACTIVITY: 'x', PLAN: [], LEVEL: 3 }, WED)).toEqual({
      lastActivityDay: null,
      streak: 0,
      minutes7d: 0,
      wordsThisWeek: 0,
      retention: null,
      reviews28d: 0,
      level: null,
      tujuan: null,
    });
  });
});

describe('new Rencana days (v2)', () => {
  it('use their own verdict; older days keep the old rule', () => {
    const WED = 20411;
    const days = {
      [WED - 2]: { b1: true, b2: true, b3: true }, // old day, done
      [WED - 1]: { v2: true, s: true, ulang: true }, // new day, streak
      [WED]: { v2: true, s: false, ulang: true, kata: true }, // not yet
    };
    expect(dayCounts(days, WED - 1)).toBe(true);
    expect(dayCounts(days, WED)).toBe(false);
    expect(streakOf(days, WED)).toBe(2);
  });

  // The app writes today's record as soon as it opens: only a finished step
  // is learning, not the record's own markers.
  it('a day with no step done is not activity', () => {
    const opened = {
      PLAN: { days: { [WED]: { v2: true, s: false, ulang: false } } },
    };
    expect(learnerRow(opened, WED).lastActivityDay).toBeNull();
    const done = {
      PLAN: { days: { [WED]: { v2: true, s: false, ulang: true } } },
    };
    expect(learnerRow(done, WED).lastActivityDay).toBe(WED);
  });
});
