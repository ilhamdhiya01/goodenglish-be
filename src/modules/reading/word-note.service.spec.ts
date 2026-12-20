/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { ForbiddenException, HttpException } from '@nestjs/common';

import type { AccessContext } from '../../common/types/access-context';
import { parseWordNote } from './reading.parse';
import { WordNoteService } from './word-note.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/gemini-json.service', () => ({ GeminiJsonService: class {} }));

const access = (o: Partial<AccessContext> = {}) =>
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

const liftNote = {
  needs_note: true,
  core: 'Lift artinya mengangkat sesuatu ke atas.',
  forms: [{ en: 'lifted', id: 'bentuk lampau' }],
  use: [
    { en: 'She lifts weights every day.', id: 'Dia angkat beban tiap hari.' },
  ],
  traps: [
    { wrong: 'He lift the box.', right: 'He lifted the box.', why: 'lampau' },
  ],
};

const setup = (answer: object = liftNote) => {
  const prisma = {
    wordNoteShared: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn((a: { create: object }) => a.create),
    },
    accessToken: { findUnique: jest.fn() },
  };
  const gemini = {
    generate: jest.fn(() => Promise.resolve(JSON.stringify(answer))),
    failed: (e: unknown) => e,
  };
  return {
    prisma,
    gemini,
    service: new WordNoteService(prisma as any, gemini as any),
  };
};

const ask = { lemma: 'Lift', meaningId: 'mengangkat', level: 'pre' as const };

describe('WordNoteService', () => {
  it('asks Gemini once and saves the note for everyone', async () => {
    const { service, prisma, gemini } = setup();
    const res = await service.note(access(), {
      ...ask,
      sentence: 'She lifts weights.',
    });
    expect(gemini.generate).toHaveBeenCalledTimes(1);
    expect(prisma.wordNoteShared.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          lemma_meaningId_level: {
            lemma: 'lift',
            meaningId: 'mengangkat',
            level: 'PRE',
          },
        },
      }),
    );
    expect(res.needsNote).toBe(true);
    expect(res.note?.forms).toEqual([['lifted', 'bentuk lampau']]);
    expect(res.cached).toBe(false);
  });

  it('serves a saved note without Gemini', async () => {
    const { service, prisma, gemini } = setup();
    prisma.wordNoteShared.findUnique.mockResolvedValue({
      needsNote: true,
      note: { core: 'x', forms: [], use: [], traps: [] },
    });
    const res = await service.note(access(), ask);
    expect(gemini.generate).not.toHaveBeenCalled();
    expect(res).toMatchObject({ needsNote: true, cached: true });
  });

  it('saves "no note needed" too, so a plain word is not asked again', async () => {
    const { service, prisma } = setup({
      needs_note: false,
      core: '',
      forms: [],
      use: [],
      traps: [],
    });
    const res = await service.note(access(), {
      lemma: 'apple',
      meaningId: 'apel',
      level: 'pre',
    });
    expect(res).toMatchObject({ needsNote: false, note: null });
    expect(prisma.wordNoteShared.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ needsNote: false }) as unknown,
      }),
    );
  });

  it('is for tokens with Bacaan only', async () => {
    const { service } = setup();
    await expect(
      service.note(access({ menus: ['VOCAB'] as never }), ask),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rate limits new notes per token', async () => {
    const { service } = setup();
    let limited: unknown = null;
    for (let i = 0; i < 25 && !limited; i++)
      await service
        .note(access(), { ...ask, meaningId: `arti ${i}` })
        .catch((e: unknown) => {
          limited = e;
        });
    expect(limited).toBeInstanceOf(HttpException);
  });
});

describe('parseWordNote', () => {
  it('turns the answer into the app note shape', () => {
    expect(parseWordNote(JSON.stringify(liftNote))).toEqual({
      needsNote: true,
      note: {
        core: 'Lift artinya mengangkat sesuatu ke atas.',
        forms: [['lifted', 'bentuk lampau']],
        use: [['She lifts weights every day.', 'Dia angkat beban tiap hari.']],
        traps: [['He lift the box.', 'He lifted the box.', 'lampau']],
      },
    });
  });

  it('treats a note without a core as no note', () => {
    expect(
      parseWordNote({
        needs_note: true,
        core: ' ',
        forms: [],
        use: [],
        traps: [],
      }),
    ).toEqual({ needsNote: false, note: null });
  });
});
