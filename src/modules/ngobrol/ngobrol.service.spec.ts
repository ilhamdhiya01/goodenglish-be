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
  LOST_MAX_SEC,
  MAX_CONNECTS,
  MAX_SEC,
  NGOBROL_MODEL,
  NgobrolService,
  PAUSE_MAX_MS,
  STARTS_FACTOR,
  TEXTS_PER_MIN,
} from './ngobrol.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/ai-settings.service', () => ({ AiSettingsService: class {} }));

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

const createPass = jest.fn();
jest.mock('@google/genai', () => ({
  Modality: { AUDIO: 'AUDIO' },
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    authTokens: { create: createPass },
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
  expireTime: string;
  liveConnectConstraints: {
    model: string;
    config: {
      systemInstruction: string;
      realtimeInputConfig: {
        automaticActivityDetection: { silenceDurationMs: number };
      };
    };
  };
}
const passConfig = () =>
  (createPass.mock.calls[0] as [{ config: PassConfig }])[0].config;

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
    createPass.mockResolvedValue({ name: 'auth_tokens/x' });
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

  describe('start', () => {
    it('gives a one-use pass with the instructions locked in', async () => {
      const { service, db } = setup();
      await expect(service.start(access(), start)).resolves.toEqual({
        id: 'new',
        token: 'auth_tokens/x',
        model: NGOBROL_MODEL,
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
      await expect(service.pause(access(), 's1')).resolves.toEqual(answer);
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
      ['ngobrol_resume_limit', { connects: MAX_CONNECTS }],
    ])('answers %s', async (message, o) => {
      const { service } = setup({ session: paused(o) });
      const p = service.resume(access(), 's1', { wait: 2 });
      await expect(code(p)).resolves.toBe(message);
      expect(createPass).not.toHaveBeenCalled();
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

  describe('transcribe', () => {
    const file = { buffer: Buffer.from('x'), size: 1 } as UploadedAudio;

    it('uses the quick model for a draft and the precise one after', async () => {
      const { service, stt } = setup({ session: row({ connectedAt: ago(9) }) });
      await expect(
        service.transcribe(access(), 's1', file, true),
      ).resolves.toEqual({ text: 'I go yesterday.', final: false });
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
      ).resolves.toEqual({ text: '', final: true });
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
