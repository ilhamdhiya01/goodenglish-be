/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { ConflictException, ForbiddenException } from '@nestjs/common';

import type { AccessContext } from '../../common/types/access-context';
import { SharedWordService } from './shared-word.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../ai/gemini-json.service', () => ({ GeminiJsonService: class {} }));
jest.mock('../../common/levels/effective-levels', () => ({
  assertLevelOpen: jest.fn(),
}));

const access = (o: Partial<AccessContext> = {}) =>
  ({
    sessionId: 's',
    tokenId: 't1',
    label: 'Admin',
    role: 'ADMIN',
    menus: ['VOCAB', 'READING'],
    levels: ['PRE'],
    expiresAt: null,
    aiDailyLimit: 30,
    roleplayDailyLimit: 5,
    ...o,
  }) as AccessContext;

const row = (o: object = {}) => ({
  id: 's1',
  level: 'PRE',
  type: 'w',
  en: 'lift',
  pron: 'lift',
  meaningId: 'mengangkat',
  example: 'She lifts weights.',
  v2: 'lifted',
  v3: 'lifted',
  source: 'Bacaan: Gym day',
  createdBy: 'Admin',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...o,
});

const setup = () => {
  const prisma = {
    sharedWord: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([row()]),
      create: jest.fn((a: { data: object }) => row(a.data)),
      update: jest.fn((a: { data: object }) => row(a.data)),
      delete: jest.fn(),
    },
    wordNoteShared: {
      findMany: jest.fn().mockResolvedValue([
        {
          lemma: 'lift',
          meaningId: 'mengangkat',
          level: 'PRE',
          needsNote: true,
          note: {
            core: 'Lift artinya mengangkat.',
            forms: [],
            use: [],
            traps: [],
          },
        },
      ]),
    },
  };
  const notes = { note: jest.fn().mockResolvedValue({}) };
  return {
    prisma,
    notes,
    service: new SharedWordService(prisma as any, notes as any),
  };
};

const add = {
  level: 'pre' as const,
  type: 'w' as const,
  en: 'Lift',
  meaningId: 'mengangkat',
  example: 'She lifts weights.',
  v2: 'Lifted',
  v3: 'lifted',
  source: 'Bacaan: Gym day',
};

describe('SharedWordService', () => {
  it('adds a word for every learner and asks for its explanation', async () => {
    const { service, prisma, notes } = setup();
    const out = await service.create(access(), add);
    expect(prisma.sharedWord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        level: 'PRE',
        en: 'lift',
        v2: 'lifted',
        v3: 'lifted',
        createdBy: 'Admin',
      }) as unknown,
    });
    expect(notes.note).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ lemma: 'lift', meaningId: 'mengangkat' }),
    );
    expect(out.note?.core).toBe('Lift artinya mengangkat.');
  });

  it('still adds the word when its explanation fails', async () => {
    const { service, notes } = setup();
    notes.note.mockRejectedValue(new Error('gemini down'));
    await expect(service.create(access(), add)).resolves.toMatchObject({
      en: 'lift',
    });
  });

  it('refuses the same word and meaning twice in a level', async () => {
    const { service, prisma } = setup();
    prisma.sharedWord.findUnique.mockResolvedValue(row());
    await expect(service.create(access(), add)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('drops half a pair of verb forms', async () => {
    const { service, prisma } = setup();
    await service.create(access(), { ...add, v3: '' });
    expect(prisma.sharedWord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ v2: '', v3: '' }) as unknown,
    });
  });

  it('lists a level for learners with Kosakata or Ulang, notes included', async () => {
    const { service } = setup();
    const list = await service.list(
      access({ role: 'LEARNER', menus: ['REVIEW'] as never }),
      'pre',
    );
    expect(list[0]).toMatchObject({
      en: 'lift',
      note: { core: expect.any(String) as unknown },
    });
    await expect(
      service.list(
        access({ role: 'LEARNER', menus: ['READING'] as never }),
        'pre',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('serves no note when the word needs none', async () => {
    const { service, prisma } = setup();
    prisma.wordNoteShared.findMany.mockResolvedValue([
      {
        lemma: 'lift',
        meaningId: 'mengangkat',
        level: 'PRE',
        needsNote: false,
        note: { core: 'old' },
      },
    ]);
    const [w] = await service.list(access(), 'pre');
    expect(w.note).toBeNull();
  });
});
