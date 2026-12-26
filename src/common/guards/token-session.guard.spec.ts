import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminOnly } from '../decorators/admin-only.decorator';
import { EndedTrial } from '../decorators/ended-trial.decorator';
import type { AccessContext } from '../types/access-context';
import { TokenSessionGuard } from './token-session.guard';

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

const past = new Date(Date.now() - 60_000);
const future = new Date(Date.now() + 86_400_000);

const token = (over: object = {}) => ({
  id: 'tok1',
  label: 'Rani',
  role: 'LEARNER',
  menus: ['VOCAB'],
  levels: ['PRE'],
  expiresAt: null,
  revokedAt: null,
  trialGoogleSub: null,
  createdAt: past,
  ...over,
});

/** The guard's answer for a route marked `endedTrial` or not. */
const ask = async (accessToken: object, endedTrial = false) => {
  class Ctrl {
    @AdminOnly(false)
    @EndedTrial(endedTrial)
    route(this: void) {}
  }
  const request = {
    user: { sub: 's1', tokenId: 'tok1' },
  } as { user: object; access?: AccessContext };
  const prisma = {
    tokenSession: {
      findUnique: jest.fn().mockResolvedValue({
        id: 's1',
        accessTokenId: 'tok1',
        revokedAt: null,
        expiresAt: future,
        lastSeenAt: new Date(),
        accessToken,
      }),
    },
  };
  const guard = new TokenSessionGuard(new Reflector(), prisma as never);
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => new Ctrl().route,
    getClass: () => Ctrl,
  } as unknown as ExecutionContext;
  try {
    await guard.canActivate(context);
    return request.access;
  } catch (e) {
    return (e as { response: { message: string } }).response.message;
  }
};

describe('TokenSessionGuard and "Coba gratis"', () => {
  it('a running trial opens everything', async () => {
    const t = token({ trialGoogleSub: 'g-9', expiresAt: future });
    expect(await ask(t)).toMatchObject({
      trial: { ended: false },
      googleOnly: true,
    });
  });

  it('a trial that is over reaches only the routes marked for it', async () => {
    const t = token({ trialGoogleSub: 'g-9', expiresAt: past });
    expect(await ask(t)).toBe('token_expired');
    expect(await ask(t, true)).toMatchObject({ trial: { ended: true } });
  });

  it('any other expired or revoked token reaches none', async () => {
    expect(await ask(token({ expiresAt: past }), true)).toBe('token_expired');
    const revoked = token({
      trialGoogleSub: 'g-9',
      expiresAt: past,
      revokedAt: past,
    });
    expect(await ask(revoked, true)).toBe('token_revoked');
  });

  it('an ordinary token is not a trial', async () => {
    expect(await ask(token())).toMatchObject({
      trial: null,
      googleOnly: false,
    });
  });
});
