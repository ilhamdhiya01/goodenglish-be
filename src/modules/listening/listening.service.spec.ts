import {
  BadGatewayException,
  Logger,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AccessContext } from '../../common/types/access-context';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { GeminiJsonService } from '../ai/gemini-json.service';
import { thisWeek, thisWeekStart } from '../../common/daily-content';
import { topicOf } from '../../common/tujuan';
import { jakartaDay } from '../ai/ai-quota.service';
import { ListeningService } from './listening.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/gemini-json.service', () => ({ GeminiJsonService: class {} }));

const text = (n: number) =>
  Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
const good = (type: 'dialog' | 'monolog' = 'dialog') =>
  JSON.stringify({
    title: 'At the station',
    type,
    lines:
      type === 'dialog'
        ? [
            { speaker: 'A', text: text(30) },
            { speaker: 'B', text: text(30) },
          ]
        : [{ speaker: 'A', text: text(60) }],
    questions: [1, 2, 3].map(() => ({
      question: 'When does it leave?',
      options: ['At 9', 'At 10', 'At 11', 'At 12'],
      answer_index: 1,
      explanation_id: 'Disebut "ten o\'clock".',
    })),
  });

const row = (o: object = {}) => ({
  id: 'i1',
  level: 'PRE',
  week: 0,
  day: new Date('2026-12-14'),
  status: 'DRAFT',
  type: 'DIALOG',
  title: 'At the station',
  lines: [
    { speaker: 'A', text: text(30) },
    { speaker: 'B', text: text(30) },
  ],
  questions: [1, 2, 3].map(() => ({
    question: 'Q?',
    options: ['a', 'b', 'c', 'd'],
    answerIndex: 1,
    explanationId: 'Karena…',
  })),
  wordCount: 60,
  createdBy: 'Admin',
  publishedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...o,
});

const access = (menus = ['LISTENING'], levels = ['PRE']) =>
  ({
    tokenId: 't1',
    menus,
    levels,
    label: 'Pelajar',
  }) as unknown as AccessContext;

const setup = (opts: { key?: boolean; replies?: (string | Error)[] } = {}) => {
  const prisma = {
    listeningItem: {
      findMany: jest.fn().mockResolvedValue([row({ status: 'PUBLISHED' })]),
      findUnique: jest.fn().mockResolvedValue(row()),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }: { data: object }) =>
        Promise.resolve(row(data)),
      ),
      update: jest.fn(({ data }: { data: object }) =>
        Promise.resolve(row(data)),
      ),
      delete: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const replies = [...(opts.replies ?? [good()])];
  const gemini = {
    client: jest.fn(() =>
      opts.key === false
        ? Promise.reject(
            new ServiceUnavailableException({ message: 'ai_unavailable' }),
          )
        : Promise.resolve({}),
    ),
    hasGemini: jest.fn().mockResolvedValue(opts.key !== false),
    generate: jest.fn(() => {
      const r = replies.shift() ?? good();
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    }),
    failed: jest.fn((e: unknown) =>
      e instanceof ServiceUnavailableException
        ? e
        : new BadGatewayException({ message: 'ai_failed' }),
    ),
  };
  const service = new ListeningService(
    prisma as unknown as PrismaService,
    gemini as unknown as GeminiJsonService,
  );
  return { service, prisma, gemini };
};

describe('ListeningService', () => {
  describe('learner list', () => {
    it('returns only published items of an allowed level', async () => {
      const { service, prisma } = setup();
      const items = await service.listPublished(access(), 'pre', 'kerja');
      expect(prisma.listeningItem.findMany.mock.calls[0][0].where).toEqual({
        level: 'PRE',
        status: 'PUBLISHED',
        AND: [
          // This calendar week (Monday to Sunday WIB) only.
          thisWeek(),
          // For every goal, or for the learner's.
          { OR: [{ goal: null }, { goal: 'kerja' }] },
        ],
      });
      expect(items[0]).toMatchObject({
        level: 'pre',
        status: 'published',
        type: 'dialog',
      });
    });

    it('an item for the goal replaces the one for every goal of its day and type', async () => {
      const { service, prisma } = setup();
      const next = new Date('2026-12-15');
      prisma.listeningItem.findMany.mockResolvedValue([
        row({ id: 'd-all', goal: null }),
        row({ id: 'd-kerja', goal: 'kerja' }),
        row({ id: 'm-all', goal: null, type: 'MONOLOG' }),
        row({ id: 'next-all', goal: null, day: next }),
      ]);
      const items = await service.listPublished(access(), 'pre', 'kerja');
      expect(items.map((i) => i.id)).toEqual(['d-kerja', 'm-all', 'next-all']);
      expect(items[0].day).toBe('2026-12-14');
    });

    it('refuses tokens without the menu or the level', async () => {
      await expect(
        setup().service.listPublished(access(['VOCAB']), 'pre'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        setup().service.listPublished(access(), 'upper'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('admin edit, publish, delete', () => {
    it('validates the edited content as a whole', async () => {
      const { service, prisma } = setup();
      await service.update('i1', { title: 'New title' });
      expect(prisma.listeningItem.update.mock.calls[0][0].data).toMatchObject({
        title: 'New title',
        wordCount: 60,
      });
      // Editing keeps who made it; speakers are not added out of nothing.
      expect(
        prisma.listeningItem.update.mock.calls[0][0].data,
      ).not.toHaveProperty('speakers');
      // Editing keeps who made it.
      expect(
        prisma.listeningItem.update.mock.calls[0][0].data,
      ).not.toHaveProperty('createdBy');
      await expect(
        service.update('i1', { lines: [{ speaker: 'A', text: 'too short' }] }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('publishes and unpublishes', async () => {
      const { service, prisma } = setup();
      await service.setPublished('i1', true);
      expect(prisma.listeningItem.update.mock.calls[0][0].data).toMatchObject({
        status: 'PUBLISHED',
      });
      await service.setPublished('i1', false);
      expect(prisma.listeningItem.update.mock.calls[1][0].data).toEqual({
        status: 'DRAFT',
        publishedAt: null,
      });
    });

    it('404s on an unknown item', async () => {
      const { service, prisma } = setup();
      prisma.listeningItem.findUnique.mockResolvedValue(null);
      await expect(service.remove('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});

describe('ListeningService › Menyimak harian', () => {
  it('admins can no longer generate weekly content', () => {
    expect('generate' in ListeningService.prototype).toBe(false);
  });

  it('admin list: one level, newest day first', async () => {
    const { service, prisma } = setup();
    await service.adminList({ level: 'pre' });
    const arg = prisma.listeningItem.findMany.mock.calls[0][0] as {
      where: object;
      orderBy: object[];
    };
    expect(arg.where).toEqual({ level: 'PRE' });
    expect(arg.orderBy).toContainEqual({ day: 'desc' });
  });

  it('deletes the days before this Monday first, also without a Gemini key', async () => {
    for (const key of [true, false]) {
      const { service, prisma } = setup({ key });
      await service.generateDaily();
      expect(prisma.listeningItem.deleteMany).toHaveBeenCalledWith({
        where: { day: { lt: thisWeekStart() } },
      });
    }
  });

  const made = (prisma: ReturnType<typeof setup>['prisma']) =>
    prisma.listeningItem.create.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data,
    );
  // Gemini answers the type it was asked for.
  const byType = (gemini: ReturnType<typeof setup>['gemini']) =>
    gemini.generate.mockImplementation(((instruction: string) =>
      Promise.resolve(
        good(instruction.includes('monologue:') ? 'monolog' : 'dialog'),
      )) as never);

  it('made by Gemini only; without a Gemini key skipped with one log line', async () => {
    const { service, gemini } = setup();
    byType(gemini);
    await service.generateDaily();
    for (const call of gemini.generate.mock.calls as unknown[][])
      expect(call[3]).toMatchObject({ geminiOnly: true });

    const noKey = setup({ key: false });
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await noKey.service.generateDaily();
    await noKey.service.generateDaily();
    expect(noKey.prisma.listeningItem.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('publishes a dialog and a monolog per level and goal for today', async () => {
    const { service, prisma, gemini } = setup();
    byType(gemini);
    prisma.listeningItem.findMany.mockResolvedValue([{ title: 'Old one' }]);
    await service.generateDaily();
    const data = made(prisma);
    expect(data).toHaveLength(24);
    expect(
      data
        .slice(0, 4)
        .map(
          (d) => `${d.level as string} ${d.goal as string} ${d.type as string}`,
        ),
    ).toEqual([
      'BEGINNER harian DIALOG',
      'BEGINNER harian MONOLOG',
      'BEGINNER kerja DIALOG',
      'BEGINNER kerja MONOLOG',
    ]);
    expect(data[0]).toMatchObject({
      week: 0,
      day: jakartaDay(),
      status: 'PUBLISHED',
      createdBy: 'Otomatis',
    });
    // This week's titles only; the topic turns daily, the monologue's
    // differs from the dialogue's.
    expect(prisma.listeningItem.findMany.mock.calls[0][0].where).toMatchObject(
      thisWeek(),
    );
    const prompts = (gemini.generate.mock.calls as unknown as [string][]).map(
      (c) => c[0],
    );
    const day = jakartaDay();
    expect(prompts[0]).toContain(`Topic: ${topicOf('harian', day)}.`);
    expect(prompts[1]).toContain(`Topic: ${topicOf('harian', day, 14)}.`);
    expect(topicOf('harian', day)).not.toBe(topicOf('harian', day, 14));
    expect(prompts[0]).toContain('Old one');
    expect(prompts[0]).not.toContain('vocabulary to use');
  });

  it('saves who speaks and the line notes', async () => {
    const speakers = {
      A: { name: 'Rina', gender: 'f' },
      B: { name: 'Dan', gender: 'm' },
    };
    const { service, prisma, gemini } = setup();
    gemini.generate.mockImplementation(((instruction: string) => {
      const reply = JSON.parse(
        good(instruction.includes('monologue:') ? 'monolog' : 'dialog'),
      ) as { lines: object[] };
      reply.lines[0] = { ...reply.lines[0], note: 'hold up = menunda' };
      return Promise.resolve(JSON.stringify({ ...reply, speakers }));
    }) as never);
    await service.generateDaily();
    const instr = (gemini.generate.mock.calls as unknown as string[][])[0][0];
    expect(instr).toContain('one woman and one man');
    expect(instr).toContain('did you, would you');
    const data = made(prisma)[0] as {
      speakers: unknown;
      lines: { note?: string }[];
    };
    expect(data.speakers).toEqual(speakers);
    expect(data.lines[0].note).toBe('hold up = menunda');
  });

  it('skips what today already has; a wrong type is asked again', async () => {
    const { service, prisma, gemini } = setup({
      // Asked for a dialog, got a monolog first.
      replies: [good('monolog'), good('dialog')],
    });
    prisma.listeningItem.findFirst.mockImplementation(((a: {
      where: { level: string; goal: string; type: string };
    }) =>
      Promise.resolve(
        a.where.level === 'PRE' &&
          a.where.goal === 'harian' &&
          a.where.type === 'DIALOG'
          ? null
          : { id: 'x' },
      )) as never);
    await service.generateDaily();
    expect(gemini.generate).toHaveBeenCalledTimes(2);
    expect(made(prisma)).toEqual([
      expect.objectContaining({ level: 'PRE', goal: 'harian', type: 'DIALOG' }),
    ]);
  });

  it('a failure or a race on one item does not stop the others', async () => {
    const { service, prisma, gemini } = setup();
    byType(gemini);
    gemini.generate.mockRejectedValueOnce(new ServiceUnavailableException());
    let calls = 0;
    prisma.listeningItem.create.mockImplementation(
      ({ data }: { data: object }) => {
        if (calls++ === 0)
          return Promise.reject(
            Object.assign(new Error('dup'), { code: 'P2002' }),
          );
        return Promise.resolve(row(data));
      },
    );
    await expect(service.generateDaily()).resolves.toBeUndefined();
    // BEGINNER harian dialog: no key; its monolog: lost the race; 22 made.
    expect(prisma.listeningItem.create).toHaveBeenCalledTimes(23);
  });
});
