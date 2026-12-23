import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { PutPengingatDto } from './dto/pengingat.dto';
import { PengingatService } from './pengingat.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));

const FCM = 'https://fcm.googleapis.com/fcm/send/abc:123';
const body = (o: object = {}) => ({
  endpoint: FCM,
  keys: { p256dh: 'BNc_-9', auth: 'tBHI-_' },
  hour: 19,
  ...o,
});
const errorsOf = (o: object) =>
  validateSync(plainToInstance(PutPengingatDto, o)).map((e) => e.property);

const setup = () => {
  const pushSubscription = {
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    upsert: jest.fn(),
  };
  const prisma = { pushSubscription, $transaction: jest.fn() };
  const service = new PengingatService(prisma as unknown as PrismaService);
  return { service, pushSubscription };
};

describe('PutPengingatDto', () => {
  it('accepts the push services of the browsers', () => {
    for (const endpoint of [
      FCM,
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
