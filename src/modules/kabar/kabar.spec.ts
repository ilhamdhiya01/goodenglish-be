import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ADMIN_ONLY_KEY } from '../../common/decorators/admin-only.decorator';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { PengingatService } from '../pengingat/pengingat.service';
import { PostKabarDto } from './dto/kabar.dto';
import { AdminKabarController, KabarController } from './kabar.controller';
import { KabarService } from './kabar.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('@nestjs/passport', () => ({ AuthGuard: () => class {} }));
jest.mock('../../common/guards/token-session.guard', () => ({
  TokenSessionGuard: class {},
}));
jest.mock('../pengingat/pengingat.service', () => ({
  PengingatService: class {},
}));

const NOW = new Date(Date.UTC(2027, 0, 1, 3));
const PESAN = {
  title: 'Selamat tahun baru',
  body: 'Hari ini santai dulu juga boleh.',
  target: 'ngobrol' as const,
};
const sub = (id: string, accessTokenId: string) => ({
  id,
  session: { accessTokenId },
});

const setup = (
  people = [
    { id: 'rani', label: 'Rani', role: 'LEARNER' },
    { id: 'bagas', label: 'Bagas', role: 'LEARNER' },
  ],
  subs = [sub('s1', 'rani'), sub('s2', 'rani')],
  publicKey: string | undefined = 'pub',
) => {
  const urutan: string[] = [];
  const prisma = {
    accessToken: {
      findMany: jest.fn((q: { where: Record<string, unknown> }) =>
        Promise.resolve(q && people),
      ),
    },
    pushSubscription: { findMany: jest.fn().mockResolvedValue(subs) },
    kabar: {
      create: jest.fn(() => {
        urutan.push('simpan');
        return Promise.resolve({ id: 'k1' });
      }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    kabarPenerima: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      groupBy: jest.fn().mockResolvedValue([]),
    },
  };
  const push = jest.fn((s: { id: string }) => {
    urutan.push('push');
    return Promise.resolve(s.id !== 's2');
  });
  const service = new KabarService(
    prisma as unknown as PrismaService,
    { get: () => publicKey } as never,
    { push } as unknown as PengingatService,
  );
  return { service, prisma, push, urutan };
};

describe('PostKabarDto', () => {
  const errorsOf = (o: object) =>
    validateSync(plainToInstance(PostKabarDto, { ...PESAN, ...o })).map(
      (e) => e.property,
    );
  it('accepts a full message, for everyone or one person', () => {
    expect(errorsOf({})).toEqual([]);
    expect(errorsOf({ to: null })).toEqual([]);
    expect(errorsOf({ to: 'rani' })).toEqual([]);
    expect(errorsOf({ title: 'a'.repeat(50), body: 'b'.repeat(150) })).toEqual(
      [],
    );
  });
  it('rejects blank or too long text and unknown pages', () => {
    expect(errorsOf({ title: '   ' })).toEqual(['title']);
    expect(errorsOf({ title: 'a'.repeat(51) })).toEqual(['title']);
    expect(errorsOf({ body: 'b'.repeat(151) })).toEqual(['body']);
    expect(errorsOf({ target: 'admin' })).toEqual(['target']);
    expect(errorsOf({ to: 5 })).toEqual(['to']);
  });
});

describe('KabarService.kirim', () => {
  it('saves the message first, then counts what got through', async () => {
    const { service, prisma, push, urutan } = setup();
    await service.kirim(PESAN, NOW);
    expect(urutan).toEqual(['simpan', 'push', 'push']);
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1' }),
      {
        title: PESAN.title,
        body: PESAN.body,
        tag: 'kabar',
        url: '/ngobrol',
      },
      86_400,
    );
    expect(prisma.kabar.update).toHaveBeenCalledWith({
      where: { id: 'k1' },
      data: { pushSent: 1, pushFailed: 1 },
    });
  });

  it('goes to learners only, unless one person is picked', async () => {
    const { service, prisma } = setup();
    await service.kirim(PESAN, NOW);
    const semua = prisma.accessToken.findMany.mock.calls[0][0].where;
    expect(semua).toMatchObject({ role: 'LEARNER', revokedAt: null });
    await service.kirim({ ...PESAN, to: 'rani' }, NOW);
    const satu = prisma.accessToken.findMany.mock.calls[1][0].where;
    expect(satu).toMatchObject({ id: 'rani', revokedAt: null });
    expect(satu.role).toBeUndefined();
    expect(prisma.kabar.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ toLabel: 'Rani' }) as unknown,
      }),
    );
  });

  it('says so when there is nobody to send to', async () => {
    const { service, prisma } = setup([]);
    await expect(service.kirim(PESAN, NOW)).rejects.toThrow(NotFoundException);
    expect(prisma.kabar.create).not.toHaveBeenCalled();
  });

  it('still leaves the bubble when push is not set up', async () => {
    const { service, prisma, push } = setup(undefined, undefined, '');
    await service.kirim(PESAN, NOW);
    expect(prisma.kabar.create).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('KabarService.saya', () => {
  const kabar = { id: 'k1', ...PESAN, toLabel: 'Rani', pushSent: 2 };
  it('gives the learner the text only, not the admin numbers', async () => {
    const { service, prisma } = setup();
    prisma.kabarPenerima.findFirst.mockResolvedValue({ closedAt: null, kabar });
    expect(await service.saya('rani')).toEqual({ id: 'k1', ...PESAN });
  });
  it('shows nothing once the newest is closed', async () => {
    const { service, prisma } = setup();
    prisma.kabarPenerima.findFirst.mockResolvedValue({ closedAt: NOW, kabar });
    expect(await service.saya('rani')).toBeNull();
    prisma.kabarPenerima.findFirst.mockResolvedValue(null);
    expect(await service.saya('rani')).toBeNull();
  });
});

it('only admins reach the sending side', () => {
  const only = (c: object) => Reflect.getMetadata(ADMIN_ONLY_KEY, c) as unknown;
  expect(only(AdminKabarController)).toBe(true);
  expect(only(KabarController)).toBe(false);
});
