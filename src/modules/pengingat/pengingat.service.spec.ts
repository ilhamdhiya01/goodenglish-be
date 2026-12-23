import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { sendNotification, WebPushError } from 'web-push';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { PutPengingatDto } from './dto/pengingat.dto';
import { PengingatService } from './pengingat.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('web-push', () => ({
  sendNotification: jest.fn(),
  WebPushError: class extends Error {
    constructor(public statusCode: number) {
      super('push');
    }
  },
}));
const send = jest.mocked(sendNotification);

const FCM = 'https://fcm.googleapis.com/fcm/send/abc:123';
const body = (o: object = {}) => ({
  endpoint: FCM,
  keys: { p256dh: 'BNc_-9', auth: 'tBHI-_' },
  hour: 19,
  ...o,
});
const errorsOf = (o: object) =>
  validateSync(plainToInstance(PutPengingatDto, o)).map((e) => e.property);

// Wednesday 23 December 2026, 19:02 WIB.
const NOW = Date.UTC(2026, 11, 23, 12, 2);
const TODAY = Date.UTC(2026, 11, 23) / 86_400_000;
const done = { v2: true, s: true, ulang: true };

const row = (o: object = {}, timeZone = 'Asia/Jakarta') => ({
  id: 'sub1',
  endpoint: FCM,
  p256dh: 'BNc_-9',
  auth: 'tBHI-_',
  hour: 19,
  lastSentDay: null,
  createdAt: new Date(Date.UTC(2026, 11, 1)),
  session: { accessToken: { id: 'tok1', timeZone } },
  ...o,
});

const setup = (
  rows: object[] = [],
  days: object = { [TODAY - 1]: done, [TODAY - 2]: done },
) => {
  const calls: string[] = [];
  send.mockReset().mockImplementation(() => {
    calls.push('send');
    return Promise.resolve({} as never);
  });
  const pushSubscription = {
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    upsert: jest.fn(),
    findMany: jest.fn().mockResolvedValue(rows),
    updateMany: jest.fn(() => {
      calls.push('mark');
      return Promise.resolve({ count: 1 });
    }),
  };
  const progressDoc = {
    findUnique: jest.fn().mockResolvedValue({ data: { days } }),
  };
  const prisma = { pushSubscription, progressDoc, $transaction: jest.fn() };
  const conf: Record<string, string> = {
    feUrl: 'http://localhost:3002',
    'push.publicKey': 'pub',
    'push.privateKey': 'priv',
  };
  const config = {
    get: (k: string) => conf[k],
    getOrThrow: (k: string) => conf[k],
  };
  const service = new PengingatService(
    prisma as unknown as PrismaService,
    config as never,
  );
  return { service, pushSubscription, calls };
};

describe('PutPengingatDto', () => {
  it('accepts the push services of the browsers', () => {
    for (const endpoint of [
      FCM,
      'https://jmt17.google.com/fcm/send/abc:123',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://web.push.apple.com/QGx',
      'https://wns2-sg2p.notify.windows.com/w/?token=B%3d',
    ])
      expect(errorsOf(body({ endpoint }))).toEqual([]);
  });

  it('rejects any other address: the server posts to it', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/a',
      'https://db:5432/',
      'https://127.0.0.1/x',
      'https://fcm.googleapis.com.evil.io/x',
      'https://evilgoogle.com/x',
      'https://fcm.googleapis.com@evil.io/x',
      'https://evil.io/fcm.googleapis.com/x',
    ])
      expect(errorsOf(body({ endpoint }))).toEqual(['endpoint']);
  });

  it('needs the keys and a full hour', () => {
    expect(errorsOf(body({ keys: undefined }))).toEqual(['keys']);
    expect(errorsOf(body({ keys: { p256dh: 'a b' } }))).toEqual(['keys']);
    for (const hour of [-1, 24, 7.5, '19'])
      expect(errorsOf(body({ hour }))).toEqual(['hour']);
  });
});

describe('PengingatService.save', () => {
  it('updates a known endpoint, so today’s reminder is not sent twice', async () => {
    const { service, pushSubscription } = setup();
    await service.save('sess2', body());
    expect(pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { sessionId: 'sess2', endpoint: { not: FCM } },
    });
    const data = {
      sessionId: 'sess2',
      p256dh: 'BNc_-9',
      auth: 'tBHI-_',
      hour: 19,
    };
    expect(pushSubscription.upsert).toHaveBeenCalledWith({
      where: { endpoint: FCM },
      create: { endpoint: FCM, ...data },
      update: data,
    });
  });
});

describe('PengingatService.kirim', () => {
  it('sends at the chosen hour, marked before it is sent', async () => {
    const { service, pushSubscription, calls } = setup([row()]);
    await service.kirim(NOW);
    expect(calls).toEqual(['mark', 'send']);
    expect(pushSubscription.updateMany).toHaveBeenCalledWith({
      where: { id: 'sub1' },
      data: { lastSentDay: TODAY },
    });
    const [to, payload, options] = send.mock.calls[0];
    expect(to).toEqual({
      endpoint: FCM,
      keys: { p256dh: 'BNc_-9', auth: 'tBHI-_' },
    });
    expect(JSON.parse(payload as string)).toMatchObject({
      title: 'Streak 2 harimu belum aman hari ini',
    });
    expect(options?.vapidDetails?.subject).toBe('https://localhost:3002');
  });

  it('follows the time zone of the token', async () => {
    // 19:02 in Jakarta is 21:02 in Jayapura.
    const { service } = setup([
      row({}, 'Asia/Jayapura'),
      row({ id: 'sub2', hour: 21 }, 'Asia/Jayapura'),
    ]);
    await service.kirim(NOW);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('not twice a day, not at another hour, not on a finished day', async () => {
    const quiet = setup([row({ lastSentDay: TODAY }), row({ hour: 18 })]);
    await quiet.service.kirim(NOW);
    expect(send).not.toHaveBeenCalled();
    const finished = setup([row()], { [TODAY]: done });
    await finished.service.kirim(NOW);
    expect(send).not.toHaveBeenCalled();
    expect(finished.pushSubscription.updateMany).not.toHaveBeenCalled();
  });

  it('forgets a dropped subscription; another failure stops nobody else', async () => {
    const { service, pushSubscription } = setup([
      row(),
      row({ id: 'sub2' }),
      row({ id: 'sub3' }),
    ]);
    const fail = (code: number) =>
      new (WebPushError as unknown as new (c: number) => Error)(code);
    send.mockRejectedValueOnce(fail(410)).mockRejectedValueOnce(fail(500));
    await service.kirim(NOW);
    expect(send).toHaveBeenCalledTimes(3);
    expect(pushSubscription.deleteMany.mock.calls.slice(1)).toEqual([
      [{ where: { id: 'sub1' } }],
    ]);
  });
});
