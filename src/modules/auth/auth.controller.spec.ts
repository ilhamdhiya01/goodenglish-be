import { ConflictException } from '@nestjs/common';
import { AuthController } from './auth.controller';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('@nestjs/jwt', () => ({ JwtService: class {} }));
jest.mock('./auth.service', () => ({ AuthService: class {} }));
jest.mock('./google-oauth', () => ({ GoogleOAuth: class {} }));
jest.mock('../../common/decorators/access-auth.decorator', () => ({
  AccessAuth: () => () => undefined,
}));

const setup = (saved: object, auth: object) => {
  const res = {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
    redirect: jest.fn(),
  };
  const sign = jest.fn<string, [object, object]>(() => 'state.jwt');
  const controller = new AuthController(
    { sessionDays: 30, ...auth } as never,
    {
      getOrThrow: (k: string) =>
        k === 'feUrl' ? 'https://app.example.com' : true,
    } as never,
    {
      enabled: true,
      redirectUri: 'https://app.example.com/cb',
      authUrl: () => 'https://google.example.com',
      identity: jest.fn().mockResolvedValue({ sub: 'g-9' }),
    } as never,
    { verify: () => ({ state: 'st', nonce: 'n', ...saved }), sign } as never,
  );
  const req = {
    hostname: 'app.example.com',
    cookies: { g_state: 'x' },
    get: () => 'Chrome',
  };
  const callback = async (code?: string, error?: string) => {
    await controller.googleCallback(
      code,
      'st',
      error,
      req as never,
      res as never,
    );
    return (res.redirect.mock.calls[0] as [string])[0].replace(
      'https://app.example.com',
      '',
    );
  };
  return { controller, req, res, sign, callback };
};

const SESSION = {
  role: 'learner',
  menus: ['plan'],
  expiresAt: new Date('2026-12-29T17:00:00Z'),
  trial: { ended: false },
};

/** The `akses` cookie set last. */
const akses = (res: { cookie: jest.Mock }): unknown => {
  const calls = res.cookie.mock.calls as [string, string][];
  return JSON.parse(calls.filter(([name]) => name === 'akses').pop()![1]);
};

const TRIAL = { link: false, trial: true, cb: '' };

describe('AuthController "Coba gratis"', () => {
  it('remembers coba=1 in the signed state', () => {
    const { controller, req, res, sign } = setup({}, {});
    controller.googleStart(undefined, '1', req as never, res as never);
    controller.googleStart('/review', undefined, req as never, res as never);
    expect(sign.mock.calls[0][0]).toMatchObject({ trial: true });
    expect(sign.mock.calls[1][0]).toMatchObject({
      trial: false,
      cb: '/review',
    });
  });

  it('a new trial starts on its welcome page, a known account does not', async () => {
    const ok = { jwt: 'j', maxAgeMs: 1, session: SESSION };
    const baru = setup(TRIAL, {
      googleTrial: jest.fn().mockResolvedValue({ ...ok, isNew: true }),
    });
    expect(await baru.callback('code')).toBe(
      '/access?google=ok&callbackUrl=%2Fcoba%2Fmulai',
    );
    expect(akses(baru.res)).toEqual({
      role: 'learner',
      menus: ['plan'],
      trialEnd: '2026-12-29T17:00:00.000Z',
    });
    const lama = setup(TRIAL, {
      googleTrial: jest.fn().mockResolvedValue({ ...ok, isNew: false }),
    });
    expect(await lama.callback('code')).toBe('/access?google=ok');
  });

  it('names why a trial was refused', async () => {
    const { callback } = setup(TRIAL, {
      googleTrial: jest
        .fn()
        .mockRejectedValue(new ConflictException({ message: 'trial_used' })),
    });
    expect(await callback('code')).toBe('/access?google=trial_used');
  });

  it("closing Google's page goes back to where it started", async () => {
    expect(await setup(TRIAL, {}).callback(undefined, 'access_denied')).toBe(
      '/?google=google_cancelled#coba',
    );
    expect(
      await setup({ ...TRIAL, trial: false }, {}).callback(
        undefined,
        'access_denied',
      ),
    ).toBe('/access?google=google_cancelled');
  });
});

describe('AuthController akses cookie', () => {
  it('follows what the token may open now, on every /auth/me', () => {
    const paid = {
      ...SESSION,
      menus: ['plan', 'ai'],
      expiresAt: new Date('2027-12-31T17:00:00Z'),
      trial: null,
    };
    const { controller, res } = setup({}, { toSessionDto: () => paid });
    expect(controller.me({} as never, res as never)).toBe(paid);
    // An end date of a paid token is not a trial's.
    expect(akses(res)).toEqual({
      role: 'learner',
      menus: ['plan', 'ai'],
      trialEnd: null,
    });
  });

  it('goes with the session at sign-out', async () => {
    const { controller, res } = setup({}, { logout: jest.fn() });
    await controller.logout({ sessionId: 's' } as never, res as never);
    const cleared = (res.clearCookie.mock.calls as [string][]).map(([n]) => n);
    expect(cleared).toEqual(['session', 'akses']);
  });
});
