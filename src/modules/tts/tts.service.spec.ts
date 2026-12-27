import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { thisWeekStart } from '../../common/daily-content';
import { TtsQueryDto } from './dto/tts-query.dto';
import { TtsService, lineVoice, splitSentences } from './tts.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));

const noContent = {
  listeningItem: { findMany: jest.fn().mockResolvedValue([]) },
  readingText: { findMany: jest.fn().mockResolvedValue([]) },
};

const service = (
  dir: string,
  url = 'http://tts:8000',
  prisma = noContent,
  version?: string,
) =>
  new TtsService(
    {
      get: (k: string) =>
        ({
          'tts.url': url,
          'tts.dir': dir,
          'tts.version': version,
          'tts.timeoutMs': 1000,
          'tts.ratePerMin': 2,
        })[k],
    } as never,
    prisma as never,
  );

const mp3 = (bytes = 'ID3fake') =>
  Promise.resolve(new Response(Buffer.from(bytes), { status: 200 }));

const status = async (p: Promise<unknown>) => {
  const e = (await p.catch((x: unknown) => x)) as HttpException;
  return [e.getStatus(), (e.getResponse() as { message: string }).message];
};

describe('TtsService', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;
  let dir: string;
  beforeEach(async () => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    dir = await mkdtemp(join(tmpdir(), 'tts-'));
  });
  afterEach(async () => {
    global.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  });

  it('makes the audio once, keeps it, and serves the kept file after', async () => {
    fetchMock.mockReturnValue(mp3());
    const s = service(dir);
    const a = await s.audio('We want to see it.', 'bf_emma', 0.95);
    const b = await s.audio('We want to see it.', 'bf_emma', 0.95);
    expect(a).toBe(b);
    expect(await readFile(a, 'utf8')).toBe('ID3fake');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://tts:8000/speak');
    expect(JSON.parse(init.body as string)).toEqual({
      text: 'We want to see it.',
      voice: 'bf_emma',
      speed: 0.95,
    });
    // No half-written leftovers.
    expect(await readdir(dir)).toHaveLength(1);
  });

  it('asks the tts service once for two requests at the same time', async () => {
    let send!: () => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((r) => (send = () => r(new Response('ID3')))),
    );
    const s = service(dir);
    const both = Promise.all([
      s.audio('Hello.', 'af_heart', 0.95),
      s.audio('Hello.', 'af_heart', 0.95),
    ]);
    await new Promise((r) => setImmediate(r));
    send();
    const [a, b] = await both;
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps voices and speeds apart, rounding the speed', async () => {
    fetchMock.mockImplementation(() => mp3());
    const s = service(dir);
    const a = await s.audio('Hi.', 'af_heart', 0.95);
    expect(await s.audio('Hi.', 'af_heart', 0.9500001)).toBe(a);
    expect(await s.audio('Hi.', 'am_michael', 0.95)).not.toBe(a);
    expect(await s.audio('Hi.', 'af_heart', 0.8)).not.toBe(a);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('never answers one voice with the audio of another', async () => {
    fetchMock.mockImplementation(() => mp3());
    const kokoro = await service(dir).audio('Hi.', 'af_heart', 0.95);
    const s = service(dir, undefined, undefined, 'supertonic3-r1');
    const supertonic = await s.audio('Hi.', 'af_heart', 0.95);
    const sha = (line: string) =>
      createHash('sha256').update(line).digest('hex');
    expect(kokoro).toContain(sha('af_heart|0.95|Hi.'));
    expect(supertonic).toContain(sha('supertonic3-r1|af_heart|0.95|Hi.'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers 503 when the service is missing, busy or unreachable, and keeps nothing', async () => {
    expect(await status(service(dir, '').audio('Hi.', 'af_heart', 1))).toEqual([
      503,
      'tts_unavailable',
    ]);
    fetchMock.mockReturnValueOnce(
      Promise.resolve(new Response('{}', { status: 503 })),
    );
    expect(await status(service(dir).audio('Hi.', 'af_heart', 1))).toEqual([
      503,
      'tts_unavailable',
    ]);
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await status(service(dir).audio('Hi.', 'af_heart', 1))).toEqual([
      503,
      'tts_unavailable',
    ]);
    expect(await readdir(dir)).toHaveLength(0);
    // A failure is not remembered: the next request tries again.
    fetchMock.mockReturnValueOnce(mp3());
    await service(dir).audio('Hi.', 'af_heart', 1);
    expect(await readdir(dir)).toHaveLength(1);
  });

  it('limits audio per token per minute', () => {
    const s = service(dir);
    s.assertRate('t1');
    s.assertRate('t1');
    expect(() => s.assertRate('t1')).toThrow(HttpException);
    expect(() => s.assertRate('t2')).not.toThrow();
  });

  it('deletes audio nobody asked for in 30 days, keeps the rest', async () => {
    const old = join(dir, 'old.mp3');
    const fresh = join(dir, 'fresh.mp3');
    await writeFile(old, 'x');
    await writeFile(fresh, 'x');
    const day = 24 * 60 * 60_000;
    const now = Date.now();
    await utimes(old, new Date(now - 31 * day), new Date(now - 31 * day));
    await utimes(fresh, new Date(now - 29 * day), new Date(now - 29 * day));
    await service(dir).deleteOld(now);
    expect(await readdir(dir)).toEqual(['fresh.mp3']);
  });
});

describe("today's audio made ahead", () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;
  let dir: string;
  const content = {
    listeningItem: {
      findMany: jest.fn().mockResolvedValue([
        {
          lines: [
            { speaker: 'A', text: 'Hi, Budi!' },
            { speaker: 'B', text: ' Hello, Rina. ' },
          ],
          speakers: { A: { gender: 'm' }, B: { gender: 'f' } },
        },
      ]),
    },
    readingText: {
      findMany: jest.fn().mockResolvedValue([
        {
          paragraphs: [{ en: 'Rina woke up late. Was it Monday?', id: '…' }],
        },
      ]),
    },
  };
  beforeEach(async () => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    dir = await mkdtemp(join(tmpdir(), 'tts-'));
  });
  afterEach(async () => {
    global.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  });

  it('splits sentences exactly as the app does', () => {
    // Same cases as goodenglish-fe lib/helpers/__tests__/reading.helper.test.ts.
    expect(
      splitSentences('Rina woke up late. "Oh no!" she said. Was it Monday?'),
    ).toEqual([
      'Rina woke up late.',
      '"Oh no!"',
      'she said.',
      'Was it Monday?',
    ]);
    expect(splitSentences('No full stop')).toEqual(['No full stop']);
  });

  it('gives each speaker the voice the app gives them by default', () => {
    expect(lineVoice('A', { A: { gender: 'f' } })).toBe('af_heart');
    expect(lineVoice('A', { A: { gender: 'm' } })).toBe('am_michael');
    expect(lineVoice('A', null)).toBe('af_heart');
    expect(lineVoice('B', null)).toBe('am_michael');
  });

  it("lists today's Menyimak lines (normal and slow) and Bacaan sentences", async () => {
    const lines = await service(dir, undefined, content).todaysLines();
    expect(lines).toEqual([
      ['Hi, Budi!', 'am_michael', 0.95],
      ['Hi, Budi!', 'am_michael', 0.8],
      ['Hello, Rina.', 'af_heart', 0.95],
      ['Hello, Rina.', 'af_heart', 0.8],
      ['Rina woke up late.', 'af_heart', 0.95],
      ['Rina woke up late.', 'af_heart', 0.8],
      ['Was it Monday?', 'af_heart', 0.95],
      ['Was it Monday?', 'af_heart', 0.8],
    ]);
    const where = (
      content.listeningItem.findMany.mock.calls[0] as [
        { where: { status: string } },
      ]
    )[0].where;
    expect(where.status).toBe('PUBLISHED');
  });

  it('makes only what is missing, and makes nothing again on the next run', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('ID3', { status: 200 })),
    );
    const s = service(dir, undefined, content);
    await s.audio('Hi, Budi!', 'am_michael', 0.95);
    fetchMock.mockClear();
    await s.prepareToday();
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(await readdir(dir)).toHaveLength(8);
    fetchMock.mockClear();
    await s.prepareToday();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prepares the whole week, and goes on where it was stopped', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('ID3', { status: 200 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const s = service(dir, undefined, content, 'supertonic3-r1');
    content.readingText.findMany.mockClear();
    const report = jest.fn();
    await expect(s.prepareWeek(report)).rejects.toThrow(HttpException);
    expect(report.mock.calls).toEqual([[1, 8, 1]]);
    expect(content.readingText.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { day: { gte: thisWeekStart() }, status: 'PUBLISHED' },
      }),
    );

    fetchMock.mockReset();
    fetchMock.mockImplementation(() => mp3());
    await s.prepareWeek(report);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(report).toHaveBeenLastCalledWith(8, 8, 7);
  });

  it('stops at the first failure and leaves the rest for next hour', async () => {
    fetchMock
      .mockReturnValueOnce(
        Promise.resolve(new Response('ID3', { status: 200 })),
      )
      .mockReturnValue(Promise.resolve(new Response('{}', { status: 503 })));
    await service(dir, undefined, content).prepareToday();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await readdir(dir)).toHaveLength(1);
  });
});

describe('TtsQueryDto', () => {
  const check = (q: Record<string, unknown>) =>
    validateSync(plainToInstance(TtsQueryDto, q)).map((e) => e.property);
  const ok = { text: ' Hi there. ', voice: 'af_heart', speed: '0.95' };

  it('accepts a good query, trimmed, speed as a number', () => {
    const q = plainToInstance(TtsQueryDto, ok);
    expect(validateSync(q)).toEqual([]);
    expect(q).toMatchObject({ text: 'Hi there.', speed: 0.95 });
  });

  it('refuses empty or long text, an unknown voice, a speed out of range', () => {
    expect(check({ ...ok, text: '   ' })).toEqual(['text']);
    expect(check({ ...ok, text: 'a'.repeat(501) })).toEqual(['text']);
    expect(check({ ...ok, voice: 'zz_nobody' })).toEqual(['voice']);
    expect(check({ ...ok, speed: '0.6' })).toEqual(['speed']);
    expect(check({ ...ok, speed: '2' })).toEqual(['speed']);
    expect(check({ ...ok, speed: 'fast' })).toEqual(['speed']);
  });
});
