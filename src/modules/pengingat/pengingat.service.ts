import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { PutPengingatDto } from './dto/pengingat.dto';

@Injectable()
export class PengingatService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One subscription per session. The app sends it again on every start
   * (new session after a new sign-in, a rotated endpoint), so a known
   * endpoint is updated, never recreated: lastSentDay must survive.
   */
  async save(sessionId: string, dto: PutPengingatDto): Promise<void> {
    const { endpoint, keys, hour } = dto;
    const data = { sessionId, p256dh: keys.p256dh, auth: keys.auth, hour };
    await this.prisma.$transaction([
      this.prisma.pushSubscription.deleteMany({
        where: { sessionId, endpoint: { not: endpoint } },
      }),
      this.prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { endpoint, ...data },
        update: data,
      }),
    ]);
  }

  async remove(sessionId: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { sessionId } });
  }
}
