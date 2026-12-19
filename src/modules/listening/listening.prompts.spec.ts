import {
  LEVEL_WORDS,
  MAX_WORDS,
  MIN_WORDS,
  dailyInstruction,
} from './listening.prompts';

describe('listening prompt length by level', () => {
  it('asks for longer texts as the level rises, within the hard limits', () => {
    const ranges = Object.values(LEVEL_WORDS);
    expect(ranges).toEqual([
      [40, 60],
      [60, 80],
      [80, 100],
      [100, 120],
      [120, 160],
    ]);
    for (const [lo, hi] of ranges) {
      expect(lo).toBeGreaterThanOrEqual(MIN_WORDS);
      expect(hi).toBeLessThanOrEqual(MAX_WORDS);
    }
  });

  it('puts the level range in the daily prompt', () => {
    expect(dailyInstruction('beginner', 'dialog', [], 'x')).toContain(
      '40–60 words in total',
    );
    expect(dailyInstruction('upper', 'monolog', [], 'x')).toContain(
      '100–120 words in total',
    );
  });
});
