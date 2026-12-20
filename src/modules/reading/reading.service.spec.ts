import {
  BadGatewayException,
  Logger,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AccessContext } from '../../common/types/access-context';
import { thisWeek, thisWeekStart } from '../../common/daily-content';
import { topicOf } from '../../common/tujuan';
import { jakartaDay } from '../ai/ai-quota.service';
import { ReadingService } from './reading.service';
import {
  LOOKUPS_PER_MIN,
  sentenceCtx,
  WordLookupService,
} from './word-lookup.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/gemini-json.service', () => ({ GeminiJsonService: class {} }));

const WEEK = [
  'commute',
  'deadline',
  'wake up',
  'study',
  'stop',
  'busy',
  'colleague',
  'make',
];
const body =
  'Rina commutes to work. Her deadline is today. She wakes up early and studies. ' +
  'The bus stopped. She is busy. Her colleagues are making tea.';
const filler = Array.from({ length: 150 }, (_, i) => `w${i}`).join(' ');
const questions: Record<string, unknown>[] = [
  ...[0, 1, 2].map(() => ({
    type: 'mcq',
    question: 'Why?',
    options: ['a', 'b', 'c', 'd'],
    answerIndex: 1,
    explanationId: 'Karena…',
  })),
  {
    type: 'true_false',
    statement: 'Rina is busy.',
    answer: true,
    explanationId: 'Ya.',
  },
  { type: 'find_word', promptId: 'Temukan "sibuk"', answer: 'busy' },
];
const good = () =>
  JSON.stringify({
    title: 'Monday',
    paragraphs: [
      { en: body, id: 'Rina…' },
      { en: filler, id: '…' },
    ],
    target_words_used: WEEK,
    glossary: [],
    questions: questions.map((q) => ({
      ...q,
      answer_index: q.answerIndex,
      explanation_id: q.explanationId,
      prompt_id: q.promptId,
    })),
  });

const row = (o: object = {}) => ({
  id: 'r1',
  level: 'PRE',
  week: 0,
  slot: 'A',
  day: new Date('2026-12-14'),
  status: 'DRAFT',
  title: 'Monday',
  paragraphs: [
    { en: body, id: 'Rina…' },
    { en: filler, id: '…' },
  ],
  targetWordsUsed: WEEK,
  glossary: [],
  questions,
  wordCount: 170,
  warnings: [],
  createdBy: 'Admin',
  publishedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...o,
});

const access = (o: Partial<AccessContext> = {}): AccessContext =>
  ({
    sessionId: 's',
    tokenId: 't1',
    label: 'Budi',
    role: 'USER',
    menus: ['READING'],
    levels: ['PRE'],
    expiresAt: null,
    aiDailyLimit: 30,
    roleplayDailyLimit: 5,
    ...o,
  }) as AccessContext;

const setup = (
  answer: () => Promise<string | undefined> = () => Promise.resolve(good()),
) => {
  const prisma = {
    readingText: {
      findMany: jest.fn().mockResolvedValue([row()]),
      findUnique: jest.fn().mockResolvedValue(row()),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn((a: { data: object }) => row(a.data)),
      update: jest.fn((a: { data: object }) => row(a.data)),
      delete: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    wordMeaning: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn((a: { create: object }) => a.create),
      update: jest.fn((a: { data: object }) => ({
        id: 'm1',
        word: 'went',
        level: 'PRE',
        sentence: '',
        lemma: 'go',
        meaningId: 'pergi',
        pron: '',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...a.data,
      })),
      delete: jest.fn(),
    },
  };
  const gemini = {
    generate: jest.fn(answer),
    hasGemini: jest.fn().mockResolvedValue(true),
    failed: (err: unknown) =>
      err instanceof HttpException ? err : new BadGatewayException(),
  };
  return {
    prisma,
    gemini,
    service: new ReadingService(prisma as any, gemini as any),
    lookup: new WordLookupService(prisma as any, gemini as any),
  };
};

describe('ReadingService', () => {
  it('lists only published texts of an allowed level', async () => {
    const { service, prisma } = setup();
    const res = await service.listPublished(access(), 'pre');
    const where = (
      prisma.readingText.findMany.mock.calls[0] as unknown as [
        { where: object },
      ]
    )[0].where;
    expect(where).toEqual({
      level: 'PRE',
      status: 'PUBLISHED',
      // This calendar week only; no goal sent: Sehari-hari, plus texts for
      // every goal.
      AND: [thisWeek(), { OR: [{ goal: null }, { goal: 'harian' }] }],
    });
    expect(res[0]).toMatchObject({ level: 'pre', slot: 'A', status: 'draft' });
    await expect(
      service.listPublished(access(), 'upper'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.listPublished(access({ menus: ['VOCAB'] as never }), 'pre'),
    ).rejects.toThrow(ForbiddenException);
  });

  it("a text for the learner's goal replaces the one for every goal in its place", async () => {
    const { service, prisma } = setup();
    const next = new Date('2026-12-15');
    prisma.readingText.findMany.mockResolvedValue([
      row({ id: 'all-day', goal: null }),
      row({ id: 'kerja-day', goal: 'kerja' }),
      row({ id: 'all-next', goal: null, day: next }),
    ]);
    const res = await service.listPublished(access(), 'pre', 'kerja');
    expect(res.map((t) => t.id)).toEqual(['kerja-day', 'all-next']);
    expect(res[0]).toMatchObject({ goal: 'kerja', day: '2026-12-14' });
  });

  it('admins can no longer generate weekly content', () => {
    expect('generate' in ReadingService.prototype).toBe(false);
  });

  it('admin list: one level, newest day first', async () => {
    const { service, prisma } = setup();
    await service.adminList({ level: 'pre' });
    const q = prisma.readingText.findMany.mock.calls[0] as unknown as [
      { where: object; orderBy: object[] },
    ];
    expect(q[0].where).toEqual({ level: 'PRE' });
    expect(q[0].orderBy).toContainEqual({ day: 'desc' });
  });

  it('re-validates edits and recomputes warnings', async () => {
    const { service, prisma } = setup();
    const res = await service.update('r1', { title: 'New' });
    expect(res.title).toBe('New');
    expect(res.warnings).toEqual([]);
    const data = prisma.readingText.update.mock.calls[0][0].data as Record<
      string,
      unknown
    >;
    // Editing keeps who made the text.
    expect(data).not.toHaveProperty('createdBy');

    await expect(
      service.update('r1', { questions: questions.slice(0, 3) as never }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('editing a daily text keeps it free of length and week-word warnings', async () => {
    const { service, prisma } = setup();
    prisma.readingText.findUnique.mockResolvedValue(row({ wordCount: 40 }));
    const res = await service.update('r1', {
      paragraphs: [{ en: 'A short text about busy bees.', id: 'Teks.' }],
    });
    expect(res.warnings).toEqual([]);
  });

  it('one published text per slot: 409 reading_slot_taken', async () => {
    const { service, prisma } = setup();
    prisma.readingText.findUnique.mockResolvedValue(row({ status: 'DRAFT' }));
    prisma.readingText.findFirst.mockResolvedValue({ id: 'other' });
    const err = await service
      .setPublished('r1', true)
      .catch((e: HttpException) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as HttpException).getResponse()).toMatchObject({
      message: 'reading_slot_taken',
    });
  });

  it('the slot check of a text looks at its own level, goal and day', async () => {
    const { service, prisma } = setup();
    const day = new Date('2026-11-23T00:00:00Z');
    prisma.readingText.findUnique.mockResolvedValue(
      row({ day, goal: 'kerja', status: 'DRAFT' }),
    );
    await service.setPublished('r1', true);
    const q = prisma.readingText.findFirst.mock.calls[0] as unknown as [
      { where: object },
    ];
    expect(q[0].where).toMatchObject({ level: 'PRE', day, goal: 'kerja' });
  });

  it('a text with warnings is published only with force', async () => {
    const { service, prisma } = setup();
    prisma.readingText.findUnique.mockResolvedValue(
      row({
        status: 'DRAFT',
        warnings: [{ code: 'word_count', count: 19, min: 150, max: 200 }],
      }),
    );
    const err = await service
      .setPublished('r1', true)
      .catch((e: HttpException) => e);
    expect(err).toBeInstanceOf(UnprocessableEntityException);
    expect((err as HttpException).getResponse()).toMatchObject({
      message: 'reading_has_warnings',
    });
    await expect(service.setPublished('r1', true, true)).resolves.toMatchObject(
      { status: 'published' },
    );
  });

  it('publishes, hides and deletes; 404 when missing', async () => {
    const { service, prisma } = setup();
    expect((await service.setPublished('r1', true)).status).toBe('published');
    expect((await service.setPublished('r1', false)).status).toBe('draft');
    await service.remove('r1');
    expect(prisma.readingText.delete).toHaveBeenCalledWith({
      where: { id: 'r1' },
    });
    prisma.readingText.findUnique.mockResolvedValue(null);
    await expect(service.remove('x')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('WordLookupService', () => {
  const lookupAnswer = () =>
    Promise.resolve(
      JSON.stringify({
        lemma: 'Go',
        meaning_id: 'pergi',
        pron: 'gou',
        v2: 'went',
        v3: 'gone',
      }),
    );

  it('asks Gemini once on a miss and saves the answer', async () => {
    const { lookup, prisma, gemini } = setup(lookupAnswer);
    const res = await lookup.lookup(access(), {
      word: 'Went',
      level: 'pre',
      sentence: 'She went home.',
    });
    expect(res).toEqual({
      word: 'went',
      lemma: 'go',
      meaningId: 'pergi',
      pron: 'gou',
      v2: 'went',
      v3: 'gone',
      cached: false,
    });
    expect(gemini.generate).toHaveBeenCalledTimes(1);
    expect(prisma.wordMeaning.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          word_level_ctx: {
            word: 'went',
            level: 'PRE',
            ctx: sentenceCtx('She went home.'),
          },
        },
        create: {
          word: 'went',
          level: 'PRE',
          ctx: sentenceCtx('She went home.'),
          sentence: 'She went home.',
          lemma: 'go',
          meaningId: 'pergi',
          pron: 'gou',
          v2: 'went',
          v3: 'gone',
        },
      }),
    );
  });

  it('fills the verb forms of a meaning saved before them, once', async () => {
    const { lookup, prisma, gemini } = setup(lookupAnswer);
    const old = {
      id: 'm1',
      lemma: 'go',
      meaningId: 'pergi (dikoreksi admin)',
      pron: 'gou',
      v2: null,
      v3: null,
    };
    prisma.wordMeaning.findUnique.mockResolvedValue(old);
    const res = await lookup.lookup(access(), { word: 'went', level: 'pre' });
    expect(gemini.generate).toHaveBeenCalledTimes(1);
    // Only the forms are filled: an admin's meaning is kept.
    expect(prisma.wordMeaning.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { v2: 'went', v3: 'gone' },
    });
    expect(res).toMatchObject({
      meaningId: 'pergi (dikoreksi admin)',
      v2: 'went',
      v3: 'gone',
      cached: true,
    });
  });

  it('does not ask again for a word that is not a verb there', async () => {
    const { lookup, prisma, gemini } = setup(lookupAnswer);
    prisma.wordMeaning.findUnique.mockResolvedValue({
      lemma: 'lift',
      meaningId: 'elevator',
      pron: 'lift',
      v2: '',
      v3: '',
    });
    const res = await lookup.lookup(access(), { word: 'lift', level: 'pre' });
    expect(gemini.generate).not.toHaveBeenCalled();
    expect(res).toMatchObject({ v2: '', v3: '', cached: true });
  });

  it('serves the cache without Gemini or rate limit', async () => {
    const { lookup, prisma, gemini } = setup(lookupAnswer);
    prisma.wordMeaning.findUnique.mockResolvedValue({
      lemma: 'go',
      meaningId: 'pergi',
      pron: 'gou',
    });
    for (let i = 0; i < LOOKUPS_PER_MIN + 5; i++) {
      const res = await lookup.lookup(access(), { word: 'went', level: 'pre' });
      expect(res.cached).toBe(true);
    }
    expect(gemini.generate).not.toHaveBeenCalled();
  });

  it('rate limits new words per token', async () => {
    const { lookup } = setup(lookupAnswer);
    for (let i = 0; i < LOOKUPS_PER_MIN; i++) {
      await lookup.lookup(access(), {
        word: `w${'a'.repeat(i)}`,
        level: 'pre',
      });
    }
    await expect(
      lookup.lookup(access(), { word: 'another', level: 'pre' }),
    ).rejects.toMatchObject({ status: 429 });
    // Another token is not affected.
    await expect(
      lookup.lookup(access({ tokenId: 't2' }), {
        word: 'another',
        level: 'pre',
      }),
    ).resolves.toMatchObject({ cached: false });
  });

  it('one meaning per sentence: the same word elsewhere is asked again', () => {
    expect(sentenceCtx('She went home.')).toBe(
      sentenceCtx('  she WENT  home. '),
    );
    expect(sentenceCtx('She went home.')).not.toBe(
      sentenceCtx('The light went out.'),
    );
    expect(sentenceCtx('')).toBe('');
    expect(sentenceCtx('x')).toHaveLength(16);
  });

  it('rate limited: falls back to a meaning saved without the sentence', async () => {
    const { lookup, prisma } = setup(lookupAnswer);
    for (let i = 0; i < LOOKUPS_PER_MIN; i++) {
      await lookup.lookup(access(), {
        word: `w${'a'.repeat(i)}`,
        level: 'pre',
        sentence: 'x',
      });
    }
    prisma.wordMeaning.findFirst.mockResolvedValue({
      lemma: 'go',
      meaningId: 'pergi',
      pron: '',
    });
    await expect(
      lookup.lookup(access(), {
        word: 'went',
        level: 'pre',
        sentence: 'She went home.',
      }),
    ).resolves.toMatchObject({ meaningId: 'pergi', cached: true });
  });

  it('admin: corrects and removes a saved meaning', async () => {
    const { lookup, prisma } = setup(lookupAnswer);
    prisma.wordMeaning.findUnique.mockResolvedValue({ id: 'm1' });
    const res = await lookup.adminUpdate('m1', {
      meaningId: ' pergi (lampau) ',
    });
    expect(res).toMatchObject({
      id: 'm1',
      meaningId: 'pergi (lampau)',
      level: 'pre',
    });
    await lookup.adminRemove('m1');
    expect(prisma.wordMeaning.delete).toHaveBeenCalledWith({
      where: { id: 'm1' },
    });
    prisma.wordMeaning.findUnique.mockResolvedValue(null);
    await expect(lookup.adminRemove('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('checks menu and level', async () => {
    const { lookup } = setup(lookupAnswer);
    await expect(
      lookup.lookup(access({ levels: ['BEGINNER'] as never }), {
        word: 'go',
        level: 'pre',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ReadingService › Bacaan harian', () => {
  const dailyData = (prisma: ReturnType<typeof setup>['prisma']) =>
    prisma.readingText.create.mock.calls.map(
      (c) => c[0].data as Record<string, unknown>,
    );

  it('made by Gemini only; without a Gemini key skipped with one log line', async () => {
    const { service, prisma, gemini } = setup();
    await service.generateDaily();
    for (const call of gemini.generate.mock.calls as unknown[][])
      expect(call[3]).toMatchObject({ geminiOnly: true });

    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    gemini.hasGemini.mockResolvedValue(false);
    prisma.readingText.create.mockClear();
    await service.generateDaily();
    await service.generateDaily();
    expect(prisma.readingText.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('publishes one text per level and goal for today, no week words', async () => {
    const { service, prisma, gemini } = setup();
    prisma.readingText.findMany.mockResolvedValue([{ title: 'Old topic' }]);
    await service.generateDaily();
    const data = dailyData(prisma);
    expect(data).toHaveLength(15);
    expect(
      data.slice(0, 4).map((d) => `${d.level as string} ${d.goal as string}`),
    ).toEqual([
      'BEGINNER harian',
      'BEGINNER kerja',
      'BEGINNER luar-negeri',
      'PRE harian',
    ]);
    expect(data[0]).toMatchObject({
      week: 0,
      slot: 'A',
      day: jakartaDay(),
      status: 'PUBLISHED',
      createdBy: 'Otomatis',
      // Length and week words don't matter: no warnings kept.
      warnings: [],
    });
    // This week's titles only; the topic of the day per goal.
    expect(prisma.readingText.findMany.mock.calls[0][0].where).toMatchObject(
      thisWeek(),
    );
    const prompt = (gemini.generate.mock.calls[0] as unknown as [string])[0];
    const day = jakartaDay();
    expect(prompt).toContain(
      `Topic: something interesting about ${topicOf('harian', day, 7)}.`,
    );
    expect((gemini.generate.mock.calls[1] as unknown as [string])[0]).toContain(
      topicOf('kerja', day, 7),
    );
    expect(prompt).toContain('Old topic');
    expect(prompt).not.toContain('vocabulary (Kosakata)');
  });

  it('deletes the days before this Monday first, also without a Gemini key', async () => {
    for (const key of [true, false]) {
      const { service, prisma, gemini } = setup();
      gemini.hasGemini.mockResolvedValue(key);
      await service.generateDaily();
      expect(prisma.readingText.deleteMany).toHaveBeenCalledWith({
        where: { day: { lt: thisWeekStart() } },
      });
    }
  });

  it("skips a level and goal that already have today's text", async () => {
    const { service, prisma, gemini } = setup();
    prisma.readingText.findFirst.mockImplementation(
      (a: { where: { level: string; goal: string } }) =>
        Promise.resolve(
          a.where.level === 'PRE' && a.where.goal === 'kerja'
            ? { id: 'x' }
            : null,
        ),
    );
    await service.generateDaily();
    const made = dailyData(prisma).map(
      (d) => `${d.level as string} ${d.goal as string}`,
    );
    expect(made).toHaveLength(14);
    expect(made).not.toContain('PRE kerja');
    expect(gemini.generate).toHaveBeenCalledTimes(14);
  });

  it('retries an answer whose find_word is not in the text', async () => {
    let n = 0;
    const missing = () => {
      const o = JSON.parse(good()) as {
        questions: { type: string; answer?: unknown }[];
      };
      o.questions[4].answer = 'zebra';
      return JSON.stringify(o);
    };
    const { service, prisma } = setup(() =>
      Promise.resolve(n++ === 0 ? missing() : good()),
    );
    prisma.readingText.findFirst.mockImplementation(
      (a: { where: { level: string; goal: string } }) =>
        Promise.resolve(
          a.where.level === 'PRE' && a.where.goal === 'harian'
            ? null
            : { id: 'x' },
        ),
    );
    await service.generateDaily();
    expect(n).toBe(2);
    expect(dailyData(prisma)).toHaveLength(1);
  });

  it('a failure or a race on one level does not stop the others', async () => {
    const { service, prisma, gemini } = setup();
    let calls = 0;
    prisma.readingText.create.mockImplementation((a: { data: object }) => {
      if (calls++ === 0)
        throw Object.assign(new Error('dup'), { code: 'P2002' });
      return row(a.data);
    });
    gemini.generate
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockImplementation(() => Promise.resolve(good()));
    await expect(service.generateDaily()).resolves.toBeUndefined();
    // BEGINNER harian: no key (no retry); BEGINNER kerja: lost the race;
    // the other 13 made.
    expect(prisma.readingText.create).toHaveBeenCalledTimes(14);
  });
});
