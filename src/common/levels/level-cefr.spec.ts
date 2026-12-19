import { LEVEL_WIRE_VALUES } from '../token/access-enums';
import { LEVEL_CEFR, LEVEL_TEXT, levelPromptName } from './level-cefr';

describe('level-cefr', () => {
  it('maps the five levels one to one onto A1, A2, B1, B2, C1', () => {
    expect(LEVEL_WIRE_VALUES.map((l) => LEVEL_CEFR[l])).toEqual([
      'A1',
      'A2',
      'B1',
      'B2',
      'C1',
    ]);
  });

  it('names one CEFR level per prompt line, never a range', () => {
    for (const l of LEVEL_WIRE_VALUES) {
      expect(LEVEL_TEXT[l]).toContain(`(CEFR ${LEVEL_CEFR[l]})`);
      expect(LEVEL_TEXT[l]).not.toMatch(/[ABC][12]\s*[–-]\s*[ABC][12]/);
    }
  });

  it('prompt name: label and CEFR; an unknown id as is', () => {
    expect(levelPromptName('pre')).toBe('Pre-intermediate (CEFR A2)');
    expect(levelPromptName('x')).toBe('x');
  });
});
