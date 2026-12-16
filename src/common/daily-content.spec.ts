// daily-content pulls jakartaDay from the quota service; keep its DB and
// config out of the test.
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('./prisma/prisma.service', () => ({ PrismaService: class {} }));

import { thisWeek, thisWeekStart } from './daily-content';
import { topicOf, TUJUAN, TUJUAN_TOPIK } from './tujuan';

describe('thisWeekStart', () => {
  it('is the Monday (WIB) of the current calendar week', () => {
    // Sunday 23:30 WIB still belongs to the week of Monday 14 December.
    expect(thisWeekStart(new Date('2026-12-20T16:30:00Z')).toISOString()).toBe(
      '2026-12-14T00:00:00.000Z',
    );
    // Monday 00:30 WIB starts a new week.
    expect(thisWeekStart(new Date('2026-12-20T17:30:00Z')).toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    );
    // A Monday itself.
    expect(thisWeekStart(new Date('2026-12-14T03:00:00Z')).toISOString()).toBe(
      '2026-12-14T00:00:00.000Z',
    );
  });

  it('thisWeek filters from that Monday on', () => {
    const now = new Date('2026-12-16T03:00:00Z');
    expect(thisWeek(now)).toEqual({ day: { gte: thisWeekStart(now) } });
  });
});

describe('topicOf', () => {
  it('turns daily and comes back after the whole list', () => {
    const day = new Date('2026-12-14T00:00:00Z');
    const next = new Date('2026-12-15T00:00:00Z');
    for (const goal of TUJUAN) {
      const n = TUJUAN_TOPIK[goal].length;
      expect(topicOf(goal, day)).not.toBe(topicOf(goal, next));
      expect(topicOf(goal, day, n)).toBe(topicOf(goal, day));
      // A full week has seven different topics.
      const week = Array.from({ length: 7 }, (_, i) =>
        topicOf(goal, new Date(day.getTime() + i * 86_400_000)),
      );
      expect(new Set(week).size).toBe(7);
    }
  });
});
