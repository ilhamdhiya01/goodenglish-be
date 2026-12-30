import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { MENU_WIRE_VALUES } from '../../common/token/access-enums';
import { hashAccessToken } from '../../common/token/access-token.util';
import { AuthService } from './auth.service';

// ESM-only / DB-bound modules are mocked out, same as critiq's specs:
// the class under test is constructed directly with hand-made fakes.
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('@nestjs/jwt', () => ({ JwtService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../../generated/prisma/client', () => ({ Prisma: {} }));
const PLAIN = 'ge_plain-token-for-tests';

const makeToken = (over: Record<string, unknown> = {}) => ({
  id: 'tok1',
  label: 'Budi',
  tokenHash: hashAccessToken(PLAIN),
  role: 'LEARNER',
  menus: ['VOCAB'],
  levels: ['BEGINNER'],
  maxDevices: 2,
  requireExam: false,
  timeZone: 'Asia/Jakarta',
  expiresAt: null,
  revokedAt: null,
  trialGoogleSub: null,
  ...over,
});

const setup = (token: unknown, activeSessions = 0) => {
  const tx = {
    tokenSession: {
      updateMany: jest.fn(),
      count: jest.fn().mockResolvedValue(activeSessions),
      create: jest.fn().mockResolvedValue({ id: 'sess1' }),
    },
    accessToken: { update: jest.fn() },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    accessToken: {
      findUnique: jest.fn().mockResolvedValue(token),
      // Google sign-in refreshing the photo: the token with the new data.
      update: jest.fn(({ data }: { data: object }) =>
        Promise.resolve({ ...(token as object), ...data }),
      ),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const jwt = {
    signAsync: jest.fn().mockResolvedValue('signed.jwt'),
    verifyAsync: jest.fn(),
  };
  const config = {
    getOrThrow: jest.fn<unknown, [string]>().mockReturnValue(30),
  };
  const service = new AuthService(prisma as any, jwt as any, config as any);
  return { service, prisma, tx, jwt, config };
};

describe('AuthService session', () => {
  it("tells the app the token's learning-day time zone", async () => {
    const { service } = setup(makeToken({ timeZone: 'Asia/Jayapura' }));
    const res = await service.redeem(PLAIN, 'Chrome');
    expect(res.session.timeZone).toBe('Asia/Jayapura');
  });

  it('hands the app the push key for "Pengingat belajar"', async () => {
    const { service, config } = setup(makeToken());
    config.getOrThrow.mockImplementation((k: string) =>
      k === 'push.publicKey'
        ? 'BKey'
        : k === 'tts.version'
          ? 'supertonic3-r1'
          : 30,
    );
    const res = await service.redeem(PLAIN, 'Chrome');
    expect(res.session.pushKey).toBe('BKey');
    expect(
      service.toSessionDto({ menus: [], levels: [], role: 'LEARNER' } as never)
        .pushKey,
    ).toBe('BKey');
  });

  it('tells the app whether the next level needs the exam', async () => {
    const { service } = setup(makeToken({ requireExam: true }));
    const res = await service.redeem(PLAIN, 'Chrome');
    expect(res.session.requireExam).toBe(true);
    expect(
      service.toSessionDto({
        label: 'Budi',
        role: 'LEARNER',
        menus: ['VOCAB'],
        levels: ['PRE'],
        expiresAt: null,
        requireExam: false,
      } as never),
    ).toMatchObject({ levels: ['pre'], requireExam: false });
  });
});

describe('AuthService.redeem', () => {
  it('looks the token up by its hash and opens a session', async () => {
    const { service, prisma, tx, jwt } = setup(makeToken());

    const res = await service.redeem(PLAIN, 'Chrome');

    expect(prisma.accessToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashAccessToken(PLAIN) },
    });
    expect(tx.tokenSession.create).toHaveBeenCalled();
    expect(jwt.signAsync).toHaveBeenCalledWith(
      { sub: 'sess1', tokenId: 'tok1' },
      { expiresIn: '30d' },
    );
    expect(res.jwt).toBe('signed.jwt');
    expect(res.session).toMatchObject({
      role: 'learner',
      menus: ['vocab'],
      levels: ['beginner'],
    });
  });

  it('rejects an unknown token', async () => {
    const { service } = setup(null);
    await expect(service.redeem(PLAIN, 'x')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects revoked and expired tokens', async () => {
    await expect(
      setup(makeToken({ revokedAt: new Date() })).service.redeem(PLAIN, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup(
        makeToken({ expiresAt: new Date(Date.now() - 1000) }),
      ).service.redeem(PLAIN, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('enforces the device limit', async () => {
    const { service, tx } = setup(makeToken({ maxDevices: 2 }), 2);
    await expect(service.redeem(PLAIN, 'x')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.tokenSession.create).not.toHaveBeenCalled();
  });

  // Two sign-ins at once must not both see a free slot: the token row is
  // locked before the sessions are counted.
  it('locks the token row before counting its devices', async () => {
    const { service, tx } = setup(makeToken());
    await service.redeem(PLAIN, 'x');
    const [sql, id] = tx.$queryRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toMatch(
      /FROM access_tokens WHERE id = \? FOR UPDATE/,
    );
    expect(id).toBe('tok1');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.tokenSession.count.mock.invocationCallOrder[0],
    );
  });

  it('replaces this browser’s previous session instead of using a new slot', async () => {
    const { service, tx, jwt } = setup(makeToken());
    jwt.verifyAsync.mockResolvedValue({ sub: 'oldSess', tokenId: 'tok1' });

    await service.redeem(PLAIN, 'x', 'old.jwt');

    const call = tx.tokenSession.updateMany.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    expect(call[0].where).toMatchObject({
      id: 'oldSess',
      accessTokenId: 'tok1',
    });
  });

  it('gives admins every menu and level even when none are stored', async () => {
    const { service } = setup(
      makeToken({ role: 'ADMIN', menus: [], levels: [] }),
    );
    const res = await service.redeem(PLAIN, 'x');
    expect(res.session.menus).toEqual(MENU_WIRE_VALUES);
    expect(res.session.levels).toEqual([
      'beginner',
      'pre',
      'inter',
      'upper',
      'adv',
    ]);
  });
});

describe('AuthService Google', () => {
  const PIC = 'https://lh3.googleusercontent.com/a/budi';
  const ID = {
    sub: 'g-123',
    email: 'budi@gmail.com',
    name: 'Budi Santoso',
    picture: PIC,
  };

  it('signs in a linked token through the same checks as a token', async () => {
    const { service, prisma, tx } = setup(
      makeToken({
        googleSub: 'g-123',
        googleEmail: 'budi@gmail.com',
        googlePicture: PIC,
      }),
    );
    const res = await service.googleLogin(ID, 'Chrome');
    expect(prisma.accessToken.findUnique).toHaveBeenCalledWith({
      where: { googleSub: 'g-123' },
    });
    expect(tx.tokenSession.create).toHaveBeenCalled();
    expect(res.session).toMatchObject({
      tokenId: 'tok1',
      googleEmail: 'budi@gmail.com',
      googlePicture: PIC,
    });
  });

  it("refreshes the avatar when the account's photo changed", async () => {
    const old = makeToken({ googleSub: 'g-123', googlePicture: 'old-url' });
    const { service, prisma } = setup(old);
    const update = jest.fn().mockResolvedValue({ ...old, googlePicture: PIC });
    (prisma.accessToken as Record<string, unknown>).update = update;
    const res = await service.googleLogin(ID, 'Chrome');
    expect(update).toHaveBeenCalledWith({
      where: { id: 'tok1' },
      data: { googlePicture: PIC },
    });
    expect(res.session.googlePicture).toBe(PIC);
  });

  it('a Google account not linked to any token: google_not_linked', async () => {
    await expect(
      setup(null).service.googleLogin(ID, 'x'),
    ).rejects.toMatchObject({
      response: { message: 'google_not_linked' },
    });
  });

  it('a revoked token or a full device list refuses Google too', async () => {
    await expect(
      setup(makeToken({ revokedAt: new Date() })).service.googleLogin(ID, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup(makeToken(), 2).service.googleLogin(ID, 'x'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('links the account to the token, and refuses one taken by another token', async () => {
    const { service, prisma } = setup(null);
    const update = jest.fn().mockResolvedValue({});
    (prisma.accessToken as Record<string, unknown>).update = update;
    await service.googleLink('tok1', ID);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'tok1' },
      data: {
        googleSub: 'g-123',
        googleEmail: 'budi@gmail.com',
        googlePicture: PIC,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        googleLinkedAt: expect.any(Date),
      },
    });

    const taken = setup(makeToken({ id: 'tok2', googleSub: 'g-123' }));
    await expect(taken.service.googleLink('tok1', ID)).rejects.toMatchObject({
      response: { message: 'google_taken' },
    });
    // Linking again to the same token is fine.
    const same = setup(makeToken({ googleSub: 'g-123' }));
    (same.prisma.accessToken as Record<string, unknown>).update = jest.fn();
    await expect(same.service.googleLink('tok1', ID)).resolves.toBeUndefined();
  });

  it('unlinks: clears every Google field', async () => {
    const { service, prisma } = setup(makeToken());
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    (prisma.accessToken as Record<string, unknown>).updateMany = updateMany;
    await service.googleUnlink('tok1');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'tok1', trialGoogleSub: null },
      data: {
        googleSub: null,
        googleEmail: null,
        googlePicture: null,
        googleLinkedAt: null,
      },
    });
  });

  // Its owner never saw the token: without Google there is no way back in.
  it("refuses to unlink a token made by 'Coba gratis'", async () => {
    const { service, prisma } = setup(makeToken());
    (prisma.accessToken as Record<string, unknown>).updateMany = jest
      .fn()
      .mockResolvedValue({ count: 0 });
    await expect(service.googleUnlink('tok1')).rejects.toMatchObject({
      response: { message: 'google_only' },
    });
  });
});

describe('AuthService "Coba gratis"', () => {
  const ID = {
    sub: 'g-9',
    email: 'rani@example.com',
    name: 'Rani Putri',
    picture: null,
  };
  // 28 Dec 2026, 22.00 WIB.
  const NOW = new Date('2026-12-28T15:00:00Z');
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  /** `by`: the token found by its linked account or by its trial account. */
  const setupTrial = (
    by: { googleSub?: unknown; trialGoogleSub?: unknown } = {},
    today = 0,
  ) => {
    const s = setup(null);
    const create = jest.fn(({ data }: { data: object }) =>
      Promise.resolve(makeToken({ createdAt: NOW, ...data })),
    );
    const count = jest.fn().mockResolvedValue(today);
    Object.assign(s.prisma.accessToken, {
      findUnique: jest.fn(({ where }: { where: Record<string, string> }) =>
        Promise.resolve(
          ('googleSub' in where ? by.googleSub : by.trialGoogleSub) ?? null,
        ),
      ),
      create,
      count,
    });
    return { ...s, create, count };
  };

  it('makes a token that ends at midnight WIB after three calendar days', async () => {
    const { service, create, count } = setupTrial();
    const res = await service.googleTrial(ID, 'Chrome');
    expect(res.isNew).toBe(true);
    expect(create.mock.calls[0][0].data).toMatchObject({
      label: 'Rani Putri',
      aiDailyLimit: 5,
      roleplayDailyLimit: 1,
      ngobrolWeeklyLimit: 1,
      googleSub: 'g-9',
      googleEmail: 'rani@example.com',
      trialGoogleSub: 'g-9',
      // 31 Dec 00.00 WIB: 28, 29 and 30 December are the three days.
      expiresAt: new Date('2026-12-30T17:00:00Z'),
    });
    expect(res.session).toMatchObject({
      label: 'Rani Putri',
      googleOnly: true,
      trial: {
        startedAt: NOW,
        ended: false,
        keptUntil: new Date('2027-03-30T17:00:00Z'),
      },
    });
    expect(res.session.menus).toEqual(MENU_WIRE_VALUES);
    // Only today's sign-ups, from 00.00 WIB.
    expect(count).toHaveBeenCalledWith({
      where: {
        trialGoogleSub: { not: null },
        createdAt: { gte: new Date('2026-12-27T17:00:00Z') },
      },
    });
  });

  it('uses the email name when Google gives no name', async () => {
    const { service, create } = setupTrial();
    await service.googleTrial({ ...ID, name: null }, 'Chrome');
    expect(create.mock.calls[0][0].data).toMatchObject({ label: 'rani' });
  });

  it('an account that already has a token just signs in', async () => {
    const mine = makeToken({ googleSub: 'g-9', googlePicture: null });
    const { service, create } = setupTrial({ googleSub: mine });
    const res = await service.googleTrial(ID, 'Chrome');
    expect(res).toMatchObject({ isNew: false, session: { tokenId: 'tok1' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('one trial per account, also after an admin unlinked it', async () => {
    const { service, create } = setupTrial({ trialGoogleSub: makeToken() });
    await expect(service.googleTrial(ID, 'x')).rejects.toMatchObject({
      response: { message: 'trial_used' },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('stops at 30 new trials a day', async () => {
    const full = setupTrial({}, 30);
    await expect(full.service.googleTrial(ID, 'x')).rejects.toMatchObject({
      response: { message: 'trial_full' },
    });
    expect(full.create).not.toHaveBeenCalled();
    await expect(
      setupTrial({}, 29).service.googleTrial(ID, 'x'),
    ).resolves.toMatchObject({ isNew: true });
  });

  it('a trial that is over still signs in; other expired tokens do not', async () => {
    const over = {
      googleSub: 'g-9',
      googlePicture: null,
      createdAt: new Date('2026-12-20T03:00:00Z'),
      expiresAt: new Date('2026-12-22T17:00:00Z'),
    };
    const trial = setupTrial({
      googleSub: makeToken({ ...over, trialGoogleSub: 'g-9' }),
    });
    const res = await trial.service.googleLogin(ID, 'x');
    expect(res.session.trial).toMatchObject({ ended: true });

    const paid = setupTrial({ googleSub: makeToken(over) });
    await expect(paid.service.googleLogin(ID, 'x')).rejects.toMatchObject({
      response: { message: 'token_expired' },
    });
  });

  it('is an ordinary token once an admin removed its end date', async () => {
    const { service } = setupTrial({
      googleSub: makeToken({
        googleSub: 'g-9',
        googlePicture: null,
        trialGoogleSub: 'g-9',
      }),
    });
    const res = await service.googleLogin(ID, 'x');
    expect(res.session).toMatchObject({ trial: null, googleOnly: true });
  });

  it('sums up the trial for its last screen', async () => {
    const { service, prisma } = setup(null);
    Object.assign(prisma, {
      progressDoc: {
        findMany: jest.fn().mockResolvedValue([
          { key: 'KNOWN', data: { a: 1, b: 1, c: 1 } },
          {
            key: 'MISTAKES',
            data: {
              v: 2,
              items: [
                { key: 'x', status: 'active', category: 'tense' },
                { key: 'y', status: 'mastered', category: 'tense' },
              ],
            },
          },
        ]),
      },
      roleplaySession: { count: jest.fn().mockResolvedValue(2) },
      ngobrolSession: { count: jest.fn().mockResolvedValue(1) },
    });
    expect(await service.trialSummary('tok1')).toEqual({
      words: 3,
      talks: 3,
      corrections: 2,
    });
    Object.assign(prisma, {
      progressDoc: { findMany: jest.fn().mockResolvedValue([]) },
      roleplaySession: { count: jest.fn().mockResolvedValue(0) },
      ngobrolSession: { count: jest.fn().mockResolvedValue(0) },
    });
    expect(await service.trialSummary('tok1')).toEqual({
      words: 0,
      talks: 0,
      corrections: 0,
    });
  });
});
