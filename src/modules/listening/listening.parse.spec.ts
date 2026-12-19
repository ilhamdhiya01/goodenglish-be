import {
  countWords,
  ListeningContentError,
  parseGenerated,
  validateContent,
} from './listening.parse';

const words = (n: number) =>
  Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

const q = (o: Partial<Record<string, unknown>> = {}) => ({
  question: 'Where are they?',
  options: ['At a cafe', 'At home', 'At school', 'At the bank'],
  answer_index: 0,
  explanation_id: 'Mereka memesan kopi.',
  ...o,
});

const base = (o: Record<string, unknown> = {}) => ({
  title: 'Morning coffee',
  type: 'dialog',
  lines: [
    { speaker: 'A', text: words(30) },
    { speaker: 'B', text: words(30) },
  ],
  questions: [q(), q(), q()],
  ...o,
});

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as ListeningContentError).code;
  }
  return 'ok';
};

describe('validateContent', () => {
  it('accepts a good dialogue and counts its words', () => {
    const c = validateContent(base());
    expect(c.wordCount).toBe(60);
    expect(c.questions[0]).toEqual({
      question: 'Where are they?',
      options: ['At a cafe', 'At home', 'At school', 'At the bank'],
      answerIndex: 0,
      explanationId: 'Mereka memesan kopi.',
    });
  });

  it('enforces 40–160 words', () => {
    expect(
      code(() =>
        validateContent(
          base({
            lines: [
              { speaker: 'A', text: words(20) },
              { speaker: 'B', text: words(19) },
            ],
          }),
        ),
      ),
    ).toBe('listening_word_count');
    expect(
      code(() =>
        validateContent(
          base({
            lines: [
              { speaker: 'A', text: words(81) },
              { speaker: 'B', text: words(80) },
            ],
          }),
        ),
      ),
    ).toBe('listening_word_count');
  });

  it('needs two speakers in a dialogue and only A in a monologue', () => {
    expect(
      code(() =>
        validateContent(base({ lines: [{ speaker: 'A', text: words(50) }] })),
      ),
    ).toBe('listening_bad_lines');
    expect(code(() => validateContent(base({ type: 'monolog' })))).toBe(
      'listening_bad_lines',
    );
    expect(
      code(() =>
        validateContent(
          base({ type: 'monolog', lines: [{ speaker: 'A', text: words(50) }] }),
        ),
      ),
    ).toBe('ok');
  });

  it('needs exactly 3 questions with 4 distinct options and a valid answer', () => {
    expect(code(() => validateContent(base({ questions: [q(), q()] })))).toBe(
      'listening_bad_questions',
    );
    expect(
      code(() =>
        validateContent(
          base({ questions: [q(), q(), q({ options: ['a', 'b', 'c'] })] }),
        ),
      ),
    ).toBe('listening_bad_questions');
    expect(
      code(() =>
        validateContent(
          base({ questions: [q(), q(), q({ options: ['a', 'A', 'c', 'd'] })] }),
        ),
      ),
    ).toBe('listening_bad_questions');
    expect(
      code(() =>
        validateContent(
          base({ questions: [q(), q(), q({ answer_index: 4 })] }),
        ),
      ),
    ).toBe('listening_bad_questions');
    expect(
      code(() =>
        validateContent(
          base({ questions: [q(), q(), q({ explanation_id: ' ' })] }),
        ),
      ),
    ).toBe('listening_bad_questions');
  });

  it('needs a title', () => {
    expect(code(() => validateContent(base({ title: '  ' })))).toBe(
      'listening_bad_title',
    );
  });

  it('accepts the camelCase shape used by admin edits', () => {
    const c = validateContent(
      base({
        questions: [1, 2, 3].map(() => ({
          question: 'Q?',
          options: ['a', 'b', 'c', 'd'],
          answerIndex: 2,
          explanationId: 'Karena…',
        })),
      }),
    );
    expect(c.questions[2].answerIndex).toBe(2);
  });
});

describe('parseGenerated / countWords', () => {
  it('parses Gemini JSON and falls back to the requested type', () => {
    const { type, ...rest } = base();
    expect(type).toBe('dialog');
    expect(parseGenerated(JSON.stringify(rest), 'dialog').type).toBe('dialog');
    expect(() => parseGenerated('{"title": "x"', 'dialog')).toThrow();
  });

  it('counts contractions and numbers as one word each', () => {
    expect(
      countWords([{ text: "I'm at the café at 9:30, it's 5 dollars." }]),
    ).toBe(10);
  });
});

describe('speakers and notes', () => {
  const pair = {
    A: { name: 'Rina', gender: 'f' },
    B: { name: 'Dan', gender: 'm' },
  };

  it('keeps a woman and a man in a dialogue', () => {
    expect(validateContent(base({ speakers: pair })).speakers).toEqual(pair);
  });

  it('is null when not given (older items)', () => {
    expect(validateContent(base()).speakers).toBeNull();
  });

  it('refuses two speakers of the same gender, or B missing', () => {
    const same = { ...pair, B: { name: 'Maya', gender: 'f' } };
    expect(code(() => validateContent(base({ speakers: same })))).toBe(
      'listening_bad_speakers',
    );
    expect(code(() => validateContent(base({ speakers: { A: pair.A } })))).toBe(
      'listening_bad_speakers',
    );
  });

  it('keeps only A in a monologue', () => {
    const c = validateContent(
      base({
        type: 'monolog',
        lines: [
          { speaker: 'A', text: words(30) },
          { speaker: 'A', text: words(30) },
        ],
        speakers: { ...pair, A: { name: 'Pengumuman', gender: 'f' } },
      }),
    );
    expect(c.speakers).toEqual({ A: { name: 'Pengumuman', gender: 'f' } });
  });

  it('keeps a trimmed note and leaves no empty one', () => {
    const c = validateContent(
      base({
        lines: [
          { speaker: 'A', text: words(30), note: '  hold up =  menunda ' },
          { speaker: 'B', text: words(30), note: '' },
        ],
      }),
    );
    expect(c.lines[0].note).toBe('hold up = menunda');
    expect(c.lines[1]).not.toHaveProperty('note');
  });
});
