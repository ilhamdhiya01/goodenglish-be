import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { AccessContext } from '../../common/types/access-context';
import type { SttService, UploadedAudio } from '../stt/stt.service';
import type { AiSettingsService } from '../ai/ai-settings.service';
import {
  HEAR_AGAIN_MS,
  HEAR_MODEL,
  HELP_MODEL,
  NOTES_SLOW_MS,
  SPARE_MODEL,
  HELPS_PER_MIN,
  LOST_MAX_SEC,
  MAX_CONNECTS,
  MAX_SEC,
  NGOBROL_MODEL,
  NgobrolService,
  PAUSE_MAX_MS,
  SEC_PER_CONNECT,
  STARTS_FACTOR,
  TEXTS_PER_MIN,
  WORDS_MODEL,
} from './ngobrol.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/ai-settings.service', () => ({ AiSettingsService: class {} }));

jest.mock('../../generated/prisma/client', () => ({
  Prisma: { DbNull: 'DbNull' },
}));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

const createPass = jest.fn();
const generateContent = jest.fn();
jest.mock('@google/genai', () => ({
  Modality: { AUDIO: 'AUDIO', TEXT: 'TEXT' },
  ThinkingLevel: { LOW: 'LOW', MINIMAL: 'MINIMAL' },
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    authTokens: { create: createPass },
    models: { generateContent },
  })),
}));

const NOW = new Date('2026-12-30T05:00:00Z');
const ago = (sec: number) => new Date(NOW.getTime() - sec * 1000);

const access = (o: object = {}) =>
  ({
    tokenId: 't1',
    role: 'USER',
    menus: ['NGOBROL'],
    levels: ['BEGINNER', 'PRE'],
    requireExam: false,
    ngobrolWeeklyLimit: 3,
    ...o,
  }) as unknown as AccessContext;

const row = (o: object = {}) => ({
  id: 's1',
  accessTokenId: 't1',
  topic: 'makanan',
  level: 'pre',
  usedSec: 0,
  connectedAt: null as Date | null,
  connects: 1,
  lostSec: 0,
  pausedAt: null as Date | null,
  endedAt: null as Date | null,
  transcript: null as object[] | null,
  turns: 0,
  notes: null as object | null,
  removed: [] as number[],
  mistakesTaken: false,
  ...o,
});

const ended = (usedSec: number) => row({ usedSec, endedAt: ago(600) });

const setup = (
  o: { week?: object[]; open?: object[]; session?: object; key?: null } = {},
) => {
  const ngobrolSession = {
    findMany: jest.fn((q: { where: { day?: unknown } }) =>
      Promise.resolve(q.where.day ? (o.week ?? []) : (o.open ?? [])),
    ),
    findUnique: jest.fn().mockResolvedValue(o.session ?? null),
    create: jest.fn().mockResolvedValue({ id: 'new' }),
    update: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    delete: jest.fn().mockResolvedValue({}),
  };
  const tx = { ngobrolSession, $queryRaw: jest.fn().mockResolvedValue([]) };
  const prisma = {
    ngobrolSession,
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const settings = {
    active: jest
      .fn()
      .mockResolvedValue(o.key === null ? null : { apiKey: 'k', model: 'm' }),
  };
  const stt = {
    hasFast: true,
    transcribe: jest.fn().mockResolvedValue({ text: 'I go yesterday.' }),
  };
  const service = new NgobrolService(
    prisma as unknown as PrismaService,
    settings as unknown as AiSettingsService,
    stt as unknown as SttService,
  );
  return { service, db: ngobrolSession, tx, stt };
};

const start = { topic: 'makanan', level: 'pre', wait: 2 } as const;

interface PassConfig {
  uses: number;
  newSessionExpireTime: string;
  expireTime: string;
  liveConnectConstraints: {
    model: string;
    config: {
      systemInstruction: string;
      inputAudioTranscription?: { languageCodes: string[] };
      realtimeInputConfig: {
        automaticActivityDetection: { silenceDurationMs: number };
      };
    };
  };
}
const passConfig = (model = NGOBROL_MODEL) =>
  (createPass.mock.calls as [{ config: PassConfig }][])
    .map(([{ config }]) => config)
    .find((c) => c.liveConnectConstraints.model === model)!;

const code = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e as HttpException,
  );
  return (err?.getResponse() as { message: string } | undefined)?.message;
};

describe('NgobrolService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: NOW });
    createPass.mockReset().mockResolvedValue({ name: 'auth_tokens/x' });
  });
  afterEach(() => jest.useRealTimers());

  it('refuses a token without the menu', async () => {
    const { service, db } = setup({ session: row() });
    const a = access({ menus: ['ROLEPLAY', 'AI'] });
    for (const call of [
      service.usage(a),
      service.start(a, start),
      service.pause(a, 's1'),
      service.resume(a, 's1', { wait: 2 }),
      service.end(a, 's1'),
    ])
      await expect(call).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(createPass).not.toHaveBeenCalled();
  });

  describe('usage', () => {
    it('counts talks of 30 seconds or more, a running one included', async () => {
      const { service, db } = setup({
        week: [
          ended(30),
          ended(29),
          row({ connectedAt: ago(40) }),
          row({ usedSec: 20, connectedAt: ago(5) }),
        ],
      });
      await expect(service.usage(access())).resolves.toEqual({
        used: 2,
        limit: 3,
        maxSec: 300,
      });
      // 30 December 2026 is a Wednesday; the week began on Monday the 28th.
      expect(db.findMany).toHaveBeenCalledWith({
        where: {
          accessTokenId: 't1',
          day: { gte: new Date('2026-12-28T00:00:00Z') },
        },
      });
    });
  });

  it('gives a trial its talks once, not again every Monday', async () => {
    // The trial began on Sunday the 27th; NOW is the Wednesday after.
    const trial = { startedAt: new Date('2026-12-27T05:00:00Z') };
    const a = access({ trial, ngobrolWeeklyLimit: 1 });
    const { service, db } = setup({ week: [ended(30)] });
    await expect(service.usage(a)).resolves.toMatchObject({ used: 1 });
    await expect(code(service.start(a, start))).resolves.toBe(
      'ngobrol_quota_exceeded',
    );
    for (const [q] of db.findMany.mock.calls)
      expect(q.where.day).toEqual({ gte: new Date('2026-12-27T00:00:00Z') });
  });

  describe('start', () => {
    it('gives a one-use pass with the instructions locked in', async () => {
      const { service, db } = setup();
      await expect(service.start(access(), start)).resolves.toEqual({
        id: 'new',
        token: 'auth_tokens/x',
        model: NGOBROL_MODEL,
        words: { token: 'auth_tokens/x', model: WORDS_MODEL },
        remainingSec: MAX_SEC,
      });
      expect(db.create).toHaveBeenCalledWith({
        data: {
          accessTokenId: 't1',
          day: new Date('2026-12-30T00:00:00Z'),
          topic: 'makanan',
          level: 'pre',
          connectedAt: NOW,
        },
      });
      const c = passConfig();
      expect(c.uses).toBe(1);
      expect(c.expireTime).toBe(ago(-(MAX_SEC + 30)).toISOString());
      expect(c.liveConnectConstraints.model).toBe(NGOBROL_MODEL);
      const live = c.liveConnectConstraints.config;
      expect(live.systemInstruction).toContain('CEFR A2');
      expect(live.systemInstruction).toContain('food');
      expect(
        live.realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
      ).toBe(2000);
      const words = passConfig(WORDS_MODEL);
      // A connection per turn, any time during the talk.
      expect(words.uses).toBeGreaterThan(30);
      expect(words.newSessionExpireTime).toBe(words.expireTime);
      expect(
        words.liveConnectConstraints.config.inputAudioTranscription,
      ).toEqual({ languageCodes: ['en-US', 'id-ID'] });
    });

    it('goes on without the pass for the words', async () => {
      const { service, db } = setup();
      createPass.mockImplementation(({ config }: { config: PassConfig }) =>
        config.liveConnectConstraints.model === WORDS_MODEL
          ? Promise.reject(new Error('boom'))
          : Promise.resolve({ name: 'auth_tokens/x' }),
      );
      await expect(service.start(access(), start)).resolves.toMatchObject({
        token: 'auth_tokens/x',
        words: null,
      });
      expect(db.delete).not.toHaveBeenCalled();
    });

    it('locks the token row before counting', async () => {
      const { service, db, tx } = setup();
      await service.start(access(), start);
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        db.findMany.mock.invocationCallOrder[0],
      );
    });

    it.each([
      ['the week is full', 3, [ended(300), ended(60), ended(30)]],
      ['the limit is 0', 0, []],
      [
        'too many short starts',
        1,
        Array.from({ length: STARTS_FACTOR }, () => ended(5)),
      ],
    ])('answers 429 when %s', async (_name, limit, week) => {
      const { service, db } = setup({ week });
      const p = service.start(access({ ngobrolWeeklyLimit: limit }), start);
      await expect(code(p)).resolves.toBe('ngobrol_quota_exceeded');
      expect(db.create).not.toHaveBeenCalled();
      expect(createPass).not.toHaveBeenCalled();
    });

    it('never refuses an unlimited token', async () => {
      const { service } = setup({
        week: Array.from({ length: 50 }, () => ended(300)),
      });
      await expect(
        service.start(access({ ngobrolWeeklyLimit: null }), start),
      ).resolves.toMatchObject({ id: 'new' });
    });

    it('ends a talk that is still open', async () => {
      const open = [row({ id: 'old', usedSec: 10, connectedAt: ago(20) })];
      const { service, db } = setup({ open });
      await service.start(access(), start);
      expect(db.update).toHaveBeenCalledWith({
        where: { id: 'old' },
        data: { usedSec: 30, connectedAt: null, endedAt: NOW },
      });
    });

    it('refuses a level the token does not have', async () => {
      const { service } = setup();
      const p = service.start(access(), { ...start, level: 'adv' });
      await expect(code(p)).resolves.toBe('level_not_allowed');
    });

    it('answers 503 without a key and leaves the quota alone', async () => {
      const { service, db } = setup({ key: null });
      await expect(service.start(access(), start)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(db.create).not.toHaveBeenCalled();
    });

    it('removes the row when Google gives no pass', async () => {
      createPass.mockRejectedValue(new Error('boom'));
      const { service, db } = setup();
      await expect(service.start(access(), start)).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      expect(db.delete).toHaveBeenCalledWith({ where: { id: 'new' } });
    });
  });

  it("hides someone else's talk", async () => {
    const { service } = setup({ session: row({ accessTokenId: 't2' }) });
    for (const call of [
      service.pause(access(), 's1'),
      service.resume(access(), 's1', { wait: 2 }),
      service.end(access(), 's1'),
    ])
      await expect(call).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('pause and end', () => {
    it('adds the seconds since the pass started', async () => {
      const session = row({ usedSec: 60, connectedAt: ago(45) });
      const { service, db } = setup({ session });
      await expect(service.pause(access(), 's1')).resolves.toEqual({
        usedSec: 105,
        remainingSec: 195,
        resumesLeft: MAX_CONNECTS - 1 + 7,
      });
      expect(db.updateMany).toHaveBeenCalledWith({
        where: {
          id: 's1',
          connects: 1,
          connectedAt: ago(45),
          endedAt: null,
        },
        data: { usedSec: 105, connectedAt: null, pausedAt: NOW },
      });
    });

    it('never counts more than the longest talk', async () => {
      const { service } = setup({ session: row({ connectedAt: ago(9000) }) });
      await expect(service.end(access(), 's1')).resolves.toEqual({
        usedSec: MAX_SEC,
        remainingSec: 0,
      });
    });

    it('may be sent twice', async () => {
      const { service, db } = setup({ session: ended(80) });
      const answer = { usedSec: 80, remainingSec: 220 };
      await expect(service.pause(access(), 's1')).resolves.toMatchObject(
        answer,
      );
      await expect(service.end(access(), 's1')).resolves.toEqual(answer);
      expect(db.updateMany).not.toHaveBeenCalled();
    });

    it('answers 409 when another request got there first', async () => {
      const { service, db } = setup({ session: row({ connectedAt: ago(9) }) });
      db.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.end(access(), 's1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('resume', () => {
    it('goes on with the talk instead of starting the topic again', async () => {
      await setup({ session: row({ pausedAt: ago(5) }) }).service.resume(
        access(),
        's1',
        { wait: 2 },
      );
      const { systemInstruction } =
        passConfig(NGOBROL_MODEL).liveConnectConstraints.config;
      expect(systemInstruction).toContain('has already begun');
      expect(systemInstruction).not.toContain('Start with this topic');
    });

    const paused = (o: object = {}) =>
      row({ usedSec: 100, pausedAt: ago(60), ...o });

    it('continues with the time left', async () => {
      const { service, db } = setup({ session: paused() });
      await expect(
        service.resume(access(), 's1', { wait: 3, lostSec: 50 }),
      ).resolves.toMatchObject({ id: 's1', remainingSec: 200 });
      expect(passConfig().expireTime).toBe(ago(-230).toISOString());
      // The pause already stopped the clock, so nothing is given back.
      expect(db.updateMany.mock.calls[0]).toMatchObject([
        { data: { usedSec: 100, lostSec: 0, connectedAt: NOW, connects: 2 } },
      ]);
    });

    it.each([
      ['what the browser says', 20, 0, 20],
      ['never more than the time since the start', 55, 0, 50],
      ['a total of one minute per talk', 40, LOST_MAX_SEC - 15, 15],
      ['nothing without a number', undefined, 0, 0],
    ])(
      'gives back time after a drop: %s',
      async (_name, lostSec, before, back) => {
        const { service, db } = setup({
          session: row({ usedSec: 90, connectedAt: ago(50), lostSec: before }),
        });
        await expect(
          service.resume(access(), 's1', { wait: 2, lostSec }),
        ).resolves.toMatchObject({ remainingSec: MAX_SEC - 140 + back });
        expect(db.updateMany.mock.calls[0]).toMatchObject([
          { data: { usedSec: 140 - back, lostSec: before + back } },
        ]);
      },
    );

    it.each([
      ['ngobrol_ended', { endedAt: NOW }],
      ['ngobrol_time_up', { usedSec: MAX_SEC }],
      ['ngobrol_pause_expired', { pausedAt: ago(PAUSE_MAX_MS / 1000 + 1) }],
      ['ngobrol_resume_limit', { usedSec: 0, connects: MAX_CONNECTS }],
    ])('answers %s', async (message, o) => {
      const { service } = setup({ session: paused(o) });
      const p = service.resume(access(), 's1', { wait: 2 });
      await expect(code(p)).resolves.toBe(message);
      expect(createPass).not.toHaveBeenCalled();
    });

    it('allows more resumes the longer the talk', async () => {
      const at = (usedSec: number) =>
        setup({
          session: paused({ usedSec, connects: MAX_CONNECTS }),
        }).service.resume(access(), 's1', { wait: 2 });
      await expect(code(at(SEC_PER_CONNECT - 1))).resolves.toBe(
        'ngobrol_resume_limit',
      );
      await expect(at(SEC_PER_CONNECT)).resolves.toMatchObject({ id: 's1' });
    });

    it('leaves the talk paused when Google gives no pass', async () => {
      createPass.mockRejectedValue(new Error('boom'));
      const { service, db } = setup({ session: paused() });
      await expect(
        service.resume(access(), 's1', { wait: 2 }),
      ).rejects.toBeInstanceOf(BadGatewayException);
      expect(db.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('help', () => {
    const HELP = {
      meaning: ' Pagi sekali! Kamu sarapan apa? ',
      question: { en: 'What do you eat?', id: 'Kamu makan apa?' },
      starts: [
        { en: 'I usually have ...', id: 'Saya biasanya makan ...' },
        { en: "I don't eat ___, but …", id: 'Saya tidak makan …, tapi …' },
        { en: 'extra', id: 'lebih' },
      ],
    };
    const ask = (raw: unknown, session: object = row({ usedSec: 9 })) => {
      const { service } = setup({ session });
      generateContent.mockResolvedValue({
        text: typeof raw === 'string' ? raw : JSON.stringify(raw),
      });
      return () => service.help(access(), 's1', { text: 'Early!' });
    };

    it('explains and gives two ways to begin, at the level of the talk', async () => {
      const go = ask(HELP);
      await expect(go()).resolves.toEqual({
        meaning: 'Pagi sekali! Kamu sarapan apa?',
        question: HELP.question,
        starts: [
          { en: 'I usually have …', id: 'Saya biasanya makan …' },
          { en: "I don't eat …, but …", id: 'Saya tidak makan …, tapi …' },
        ],
      });
      expect(generateContent.mock.calls[0]).toMatchObject([
        {
          model: HELP_MODEL,
          contents: [{ parts: [{ text: 'Early!' }] }],
          config: {
            systemInstruction: expect.stringContaining('CEFR A2') as string,
          },
        },
      ]);
    });

    it.each([
      ['no JSON', 'sorry'],
      ['null', 'null'],
      ['no question', { ...HELP, question: { en: '', id: '' } }],
      ['no starts', { ...HELP, starts: ['I …'] }],
    ])('answers 502 on %s', async (_name, raw) => {
      await expect(ask(raw)()).rejects.toBeInstanceOf(BadGatewayException);
    });

    it('stops at the limit per minute, and once the talk ended', async () => {
      const go = ask(HELP);
      for (let i = 0; i < HELPS_PER_MIN; i++) await go();
      await expect(code(go())).resolves.toBe('ngobrol_help_rate_limited');
      expect(generateContent).toHaveBeenCalledTimes(HELPS_PER_MIN);
      await expect(code(ask(HELP, ended(80))())).resolves.toBe('ngobrol_ended');
    });
  });

  describe('notes', () => {
    const talk = [
      { role: 'ai' as const, text: 'What do you do in the morning?' },
      {
        role: 'user' as const,
        text: 'I am usually wake up at six. I like tea.',
      },
      { role: 'ai' as const, text: 'And your brother?' },
      { role: 'user' as const, text: 'He is go to school by bus.' },
    ];
    const correction = (
      original: string,
      corrected: string,
      rule = 'none',
      importance = 'wrong',
    ) => ({
      original,
      corrected,
      importance,
      explanation_id: 'Tidak perlu “am”.',
      category: 'am-is-are',
      rule,
    });
    /** One sentence with these mistakes in it. */
    const sentence = (...mistakes: object[]) => ({ text: '', mistakes });
    const TWICE = 'aturan-dasar/jangan-be-dobel';
    const answer = (o: object = {}) => ({
      text: JSON.stringify({
        summary_id: 'Kamu menceritakan pagimu.',
        sentences: [
          sentence(
            correction(
              'I am usually wake up at six.',
              'I usually wake up at six.',
              TWICE,
            ),
          ),
          sentence(
            correction('He is go to school by bus.', 'He goes by bus.', TWICE),
            correction('I has a cat.', 'I have a cat.'), // never said
          ),
          sentence(correction('i like tea', 'I like tea.')), // only capitals
          sentence(), // fine
        ],
        natural: null,
        ...o,
      }),
    });
    const running = (o: object = {}) =>
      row({ usedSec: 0, connectedAt: ago(60), ...o });
    /** Lets what runs in the background finish. */
    const settle = () => jest.advanceTimersByTimeAsync(0);

    it('keeps the text at the end and writes the notes by itself', async () => {
      const { service, db } = setup({ session: running() });
      generateContent.mockResolvedValue(answer());
      await service.end(access(), 's1', { transcript: talk });
      expect(db.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            usedSec: 60,
            connectedAt: null,
            endedAt: NOW,
            transcript: talk,
            turns: 2,
          },
        }),
      );
      await settle();
      expect(db.updateMany).toHaveBeenLastCalledWith({
        where: { id: 's1', turns: { gt: 0 }, notes: { equals: 'DbNull' } },
        data: {
          notes: {
            summary: 'Kamu menceritakan pagimu.',
            // One rule broken twice is one correction; the invented quote and
            // the change of capitals are gone.
            corrections: [
              {
                id: 0,
                original: 'I am usually wake up at six.',
                corrected: 'I usually wake up at six.',
                explanation: 'Tidak perlu “am”.',
                category: 'am-is-are',
                rule: TWICE,
                importance: 'wrong',
                times: 1,
              },
              {
                id: 1,
                original: 'He is go to school by bus.',
                corrected: 'He goes by bus.',
                explanation: 'Tidak perlu “am”.',
                category: 'am-is-are',
                rule: TWICE,
                importance: 'wrong',
                times: 1,
              },
            ],
            natural: null,
          },
        },
      });
    });

    it('uses the text of the last pause when the end brings none', async () => {
      const { service } = setup({
        session: row({ usedSec: 60, transcript: talk, turns: 2 }),
      });
      generateContent.mockResolvedValue(answer());
      await service.end(access(), 's1');
      await settle();
      expect(generateContent).toHaveBeenCalledTimes(1);
    });

    it('writes none for a short talk or one without an answer', async () => {
      await setup({
        session: running({ connectedAt: ago(20) }),
      }).service.end(access(), 's1', { transcript: talk });
      await setup({ session: running() }).service.end(access(), 's1', {
        transcript: talk.slice(0, 1),
      });
      await settle();
      expect(generateContent).not.toHaveBeenCalled();
      for (const s of [row({ usedSec: 60, turns: 2 }), ended(60)]) {
        expect(
          await code(setup({ session: s }).service.notes(access(), 's1')),
        ).toBe('ngobrol_no_notes');
      }
    });

    const over = (o: object = {}) =>
      row({ usedSec: 60, endedAt: ago(5), transcript: talk, turns: 2, ...o });

    it('waits for notes being written instead of asking twice', async () => {
      const { service } = setup({ session: over() });
      let done!: (r: object) => void;
      generateContent.mockReturnValue(new Promise((r) => (done = r)));
      const both = [1, 2].map(() => service.notes(access(), 's1'));
      await settle();
      done(answer());
      const [a, b] = await Promise.all(both);
      expect(a.notes?.corrections).toHaveLength(2);
      expect(b.notes).toEqual(a.notes);
      expect(generateContent).toHaveBeenCalledTimes(1);
    });

    it('asks another model when the first one is busy', async () => {
      const { service } = setup({ session: over() });
      generateContent
        .mockRejectedValueOnce(new Error('503'))
        .mockResolvedValue(answer());
      const { notes } = await service.notes(access(), 's1');
      expect(notes?.corrections).toHaveLength(2);
      expect(generateContent).toHaveBeenLastCalledWith(
        expect.objectContaining({ model: SPARE_MODEL }),
      );
    });

    it('asks another model when the first one stays silent', async () => {
      const { service } = setup({ session: over() });
      generateContent
        .mockReturnValueOnce(new Promise(() => {}))
        .mockResolvedValue(answer());
      const asked = service.notes(access(), 's1');
      await jest.advanceTimersByTimeAsync(NOTES_SLOW_MS - 1);
      expect(generateContent).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect((await asked).notes?.corrections).toHaveLength(2);
      expect(generateContent).toHaveBeenCalledTimes(2);
    });

    it('answers null when the AI fails, and can be asked again', async () => {
      const { service } = setup({ session: over() });
      generateContent
        .mockRejectedValueOnce(new Error('503'))
        .mockRejectedValueOnce(new Error('503'));
      await expect(service.notes(access(), 's1')).resolves.toMatchObject({
        notes: null,
        transcript: talk,
      });
      generateContent.mockResolvedValue(answer());
      const { notes } = await service.notes(access(), 's1');
      expect(notes?.summary).toBe('Kamu menceritakan pagimu.');
    });

    it('never shows a summary in English', async () => {
      const { service } = setup({ session: over() });
      generateContent.mockResolvedValue(
        answer({ summary_id: 'The learner talked about tea.' }),
      );
      const { notes } = await service.notes(access(), 's1');
      expect(notes?.summary).toMatch(/^Kamu/);
    });

    /** What is shown when the learner said `texts`. */
    const shown = async (texts: string[], mistakes: object[]) => {
      const transcript = texts.map((text) => ({ role: 'user', text }));
      const { service } = setup({ session: over({ transcript }) });
      generateContent.mockResolvedValue(
        answer({ sentences: [sentence(...mistakes)] }),
      );
      const { notes } = await service.notes(access(), 's1');
      return notes?.corrections.map((c) => [c.original, c.times]);
    };

    it('shows every mistake, however many, also of the same rule', async () => {
      const said = Array.from({ length: 12 }, (_, i) => `She like tea ${i}.`);
      await expect(
        shown(
          said,
          said.map((x) => correction(x, x.replace('like', 'likes'), TWICE)),
        ),
      ).resolves.toEqual(said.map((x) => [x, 1]));
    });

    it('puts the most important first and leaves out what is fine', async () => {
      await expect(
        shown(
          ['I go to office. He like tea. I am boring. I got a cut. So so.'],
          [
            correction('I go to office.', 'I go to the office.', '', 'small'),
            correction('He like tea.', 'He likes tea.', '', 'wrong'),
            correction('I am boring.', 'I am bored.', '', 'meaning'),
            correction('I got a cut.', 'I got a cat.', '', 'unclear'),
            correction('So so.', 'Not bad.', '', 'ok'),
          ],
        ),
      ).resolves.toEqual([
        ['I am boring.', 1],
        ['He like tea.', 1],
        ['I go to office.', 1],
      ]);
    });

    it('never corrects a stumble, and counts a sentence said twice once', async () => {
      await expect(
        shown(
          [
            'I rode I rode my my bike.',
            'He like tea.',
            'I like cola cold cola.',
            'I want to go to home to sleep.',
          ],
          [
            correction('I rode I rode my my bike.', 'I rode my bike.'),
            correction('He like tea.', 'He likes tea.'),
            correction('He like tea.', 'He likes tea.'),
            correction('I like cola cold cola.', 'I like cold cola.'),
            correction(
              'I want to go to home to sleep.',
              'I want to go home to sleep.',
            ),
          ],
        ),
      ).resolves.toEqual([
        ['He like tea.', 2],
        ['I want to go to home to sleep.', 1],
      ]);
      const { contents } = (
        generateContent.mock.lastCall as [
          { contents: { parts: { text: string }[] }[] },
        ]
      )[0];
      expect(contents[0].parts[0].text).toContain('LEARNER: I rode my bike.');
    });

    it('never leaves "more better" in a correction', async () => {
      const { service } = setup({
        session: over({
          transcript: [{ role: 'user', text: 'I think my bike more better.' }],
        }),
      });
      generateContent.mockResolvedValue(
        answer({
          sentences: [
            sentence(
              correction('my bike more better', 'my bike is more better'),
            ),
          ],
          natural: {
            original: 'I think my bike more better.',
            natural: 'My bike has improved.',
            explanation_id: 'Lebih umum.',
          },
        }),
      );
      const { notes } = await service.notes(access(), 's1');
      expect(notes?.corrections[0].corrected).toBe('I think my bike is better');
      expect(notes?.natural).toBeNull(); // there is a mistake in it
    });

    it('gives a short part the words next to it, but no other mistake', async () => {
      const transcript = [
        'Yeah, I want to improve my cooking skill. Every day I watch.',
        'It is good because I make more better food and he go home.',
        'If I will get a new job I move.',
      ].map((text) => ({ role: 'user', text }));
      const { service } = setup({ session: over({ transcript }) });
      generateContent.mockResolvedValue(
        answer({
          sentences: [
            sentence(correction('cooking skill', 'cooking skills')),
            sentence(
              correction('more better', 'better'),
              correction('he go', 'He goes.'),
            ),
            sentence(correction('If I will get', 'If I get')),
          ],
        }),
      );
      const { notes } = await service.notes(access(), 's1');
      expect(notes?.corrections.map((c) => [c.original, c.corrected])).toEqual([
        ['to improve my cooking skill', 'to improve my cooking skills'],
        ['I make more better food', 'I make better food'],
        ['he go home.', 'He goes home.'],
        ['If I will get a new', 'If I get a new'],
      ]);
    });

    const saved = {
      summary: 'Kamu …',
      natural: null,
      corrections: [{ id: 0 }, { id: 1 }],
    };

    it('hands the mistakes over once, without the removed ones', async () => {
      const { service, db } = setup({
        session: over({ notes: saved, removed: [1] }),
      });
      await expect(service.mistakes(access(), 's1')).resolves.toEqual([
        { id: 0 },
      ]);
      db.updateMany.mockResolvedValue({ count: 0 }); // the other device
      await expect(service.mistakes(access(), 's1')).resolves.toEqual([]);
    });

    it('lists the finished talks without their text', async () => {
      const { service, db } = setup();
      db.findMany.mockResolvedValue([
        over({ notes: saved, removed: [1], createdAt: NOW }),
        over({ notes: saved, removed: [0, 1], createdAt: NOW }),
        over({ createdAt: NOW }),
      ]);
      const list = await service.history(access());
      expect(list.map((t) => [t.corrections, t.fresh])).toEqual([
        [1, true],
        [0, false],
        [null, false],
      ]);
      expect(list[0]).not.toHaveProperty('transcript');
    });

    it('deletes what was said, but not the seconds that count', async () => {
      const running = row({ usedSec: 20, connectedAt: ago(40), turns: 2 });
      const { service, db } = setup({ session: running });
      await service.forget(access(), 's1');
      expect(db.update).toHaveBeenCalledWith({
        where: { id: 's1' },
        data: {
          usedSec: 60,
          endedAt: NOW,
          connectedAt: null,
          turns: 0,
          transcript: 'DbNull',
          notes: 'DbNull',
          removed: [],
        },
      });
      expect(db.delete).not.toHaveBeenCalled();
    });

    it("keeps someone else's talk closed", async () => {
      const { service, db } = setup({ session: over({ notes: saved }) });
      const other = access({ tokenId: 't2' });
      for (const p of [
        service.notes(other, 's1'),
        service.mistakes(other, 's1'),
        service.remove(other, 's1', { removed: [0] }),
        service.forget(other, 's1'),
      ]) {
        await expect(p).rejects.toBeInstanceOf(NotFoundException);
      }
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe('transcribe', () => {
    const file = { buffer: Buffer.from('x'), size: 1 } as UploadedAudio;
    const heard = (...texts: string[]) => ({
      candidates: [
        { content: { parts: [...texts.map((text) => ({ text })), {}] } },
      ],
    });
    // Gemini fails unless a test says otherwise: Whisper writes.
    beforeEach(() => {
      generateContent.mockReset();
      generateContent.mockRejectedValue(new Error('503'));
    });

    it('is written by Gemini', async () => {
      const { service, stt } = setup({ session: row({ connectedAt: ago(9) }) });
      generateContent.mockResolvedValueOnce(heard(' Aku pergi. ', 'I go.'));
      await expect(
        service.transcribe(access(), 's1', file, true),
      ).resolves.toEqual({ text: 'Aku pergi. I go.', final: true, sure: true });
      expect(generateContent.mock.calls[0]).toMatchObject([
        {
          model: HEAR_MODEL,
          config: { httpOptions: { apiVersion: 'v1alpha' } },
          contents: [
            {
              parts: [{ inlineData: { mimeType: 'audio/wav', data: 'eA==' } }],
            },
          ],
        },
      ]);
      // Nobody spoke: empty, and Whisper is not asked for a guess.
      generateContent.mockResolvedValueOnce(heard());
      await expect(
        service.transcribe(access(), 's1', file, false),
      ).resolves.toEqual({ text: '', final: true, sure: true });
      expect(stt.transcribe).not.toHaveBeenCalled();
      // Two unusable answers.
      generateContent.mockResolvedValueOnce({ candidates: [] });
      await expect(
        service.transcribe(access(), 's1', file, false),
      ).resolves.toMatchObject({ text: 'I go yesterday.' });
    });

    it('asks Gemini once more when it is slow, and takes the first answer', async () => {
      const { service, stt } = setup({ session: row({ connectedAt: ago(9) }) });
      generateContent.mockReturnValueOnce(new Promise(() => {}));
      generateContent.mockResolvedValueOnce(heard('I go.'));
      const said = service.transcribe(access(), 's1', file, false);
      await jest.advanceTimersByTimeAsync(HEAR_AGAIN_MS - 1);
      expect(generateContent).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(said).resolves.toEqual({
        text: 'I go.',
        final: true,
        sure: true,
      });
      expect(generateContent).toHaveBeenCalledTimes(2);
      expect(stt.transcribe).not.toHaveBeenCalled();
    });

    it('without Gemini uses the quick model for a draft and the precise one after', async () => {
      const { service, stt } = setup({ session: row({ connectedAt: ago(9) }) });
      await expect(
        service.transcribe(access(), 's1', file, true),
      ).resolves.toEqual({
        text: 'I go yesterday.',
        final: false,
        sure: false,
      });
      expect(stt.transcribe).toHaveBeenLastCalledWith(
        file,
        'auto',
        undefined,
        true,
      );
      await expect(
        service.transcribe(access(), 's1', file, false),
      ).resolves.toMatchObject({ final: true });
      // Without a quick one a draft is already as good as it gets.
      stt.hasFast = false;
      await expect(
        service.transcribe(access(), 's1', file, true),
      ).resolves.toMatchObject({ final: true });
    });

    it('answers an empty text when nothing was said', async () => {
      const { service, stt } = setup({ session: row() });
      stt.transcribe.mockRejectedValueOnce(
        new HttpException({ field: 'audio', message: 'stt_no_speech' }, 422),
      );
      await expect(
        service.transcribe(access(), 's1', file, false),
      ).resolves.toEqual({ text: '', final: true, sure: false });
      stt.transcribe.mockRejectedValueOnce(
        new HttpException({ field: 'audio', message: 'stt_busy' }, 503),
      );
      await expect(
        service.transcribe(access(), 's1', file, false),
      ).rejects.toMatchObject({ response: { message: 'stt_busy' } });
    });

    it('takes the last words shortly after the end, not later', async () => {
      await expect(
        setup({ session: row({ endedAt: ago(20) }) }).service.transcribe(
          access(),
          's1',
          file,
          false,
        ),
      ).resolves.toMatchObject({ text: 'I go yesterday.' });
      await expect(
        setup({ session: ended(100) }).service.transcribe(
          access(),
          's1',
          file,
          false,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("refuses someone else's talk and too many recordings", async () => {
      const { service, stt } = setup({ session: row() });
      await expect(
        service.transcribe(access({ tokenId: 't2' }), 's1', file, true),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(stt.transcribe).not.toHaveBeenCalled();
      for (let i = 0; i < TEXTS_PER_MIN; i++) {
        await service.transcribe(access(), 's1', file, true);
      }
      await expect(
        service.transcribe(access(), 's1', file, true),
      ).rejects.toMatchObject({ status: 429 });
    });
  });
});
