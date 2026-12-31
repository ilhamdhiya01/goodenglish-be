import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PengingatService } from '../pengingat/pengingat.service';
import type {
  KabarAdminDto,
  KabarSayaDto,
  KabarTarget,
  PostKabarDto,
} from './dto/kabar.dto';

/** A phone that is off for longer than a day only gets the bubble. */
const TTL = 24 * 60 * 60;
const RIWAYAT = 20;

/** Tokens that can still open the app. */
const aktif = (now: Date) => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

@Injectable()
export class KabarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly pengingat: PengingatService,
  ) {}

  private subs(accessTokenIds: string[]) {
    return this.prisma.pushSubscription.findMany({
      where: {
        session: { revokedAt: null, accessTokenId: { in: accessTokenIds } },
      },
      include: { session: { select: { accessTokenId: true } } },
    });
  }

  /** Everything "Kirim pesan" shows: who can get one, and what was sent. */
  async admin(now = new Date()): Promise<KabarAdminDto> {
    const [people, rows] = await Promise.all([
      this.prisma.accessToken.findMany({
        where: aktif(now),
        select: { id: true, label: true, role: true },
        orderBy: { label: 'asc' },
      }),
      this.prisma.kabar.findMany({
        orderBy: { createdAt: 'desc' },
        take: RIWAYAT,
      }),
    ]);
    const [subs, counts] = await Promise.all([
      this.subs(people.map((p) => p.id)),
      this.prisma.kabarPenerima.groupBy({
        by: ['kabarId'],
        where: { kabarId: { in: rows.map((r) => r.id) } },
        // seenAt counts only the rows where it is set.
        _count: { _all: true, seenAt: true },
      }),
    ]);
    return {
      people: people.map((p) => ({
        id: p.id,
        label: p.label,
        admin: p.role === 'ADMIN',
        devices: subs.filter((s) => s.session.accessTokenId === p.id).length,
      })),
      sent: rows.map((r) => {
        const n = counts.find((c) => c.kabarId === r.id)?._count;
        return {
          id: r.id,
          title: r.title,
          body: r.body,
          target: r.target as KabarTarget,
          toLabel: r.toLabel,
          createdAt: r.createdAt,
          pushSent: r.pushSent,
          pushFailed: r.pushFailed,
          recipients: n?._all ?? 0,
          seen: n?.seenAt ?? 0,
          removed: r.removedAt !== null,
        };
      }),
    };
  }

  async kirim(dto: PostKabarDto, now = new Date()): Promise<null> {
    const { title, body, target, to } = dto;
    const people = await this.prisma.accessToken.findMany({
      // "All learners" leaves the admins out; one can be picked by name.
      where: { ...aktif(now), ...(to ? { id: to } : { role: 'LEARNER' }) },
      select: { id: true, label: true },
    });
    if (!people.length) throw new NotFoundException('kabar_no_recipient');
    // Saved before sending, so a notification always has its bubble.
    const { id } = await this.prisma.kabar.create({
      data: {
        title,
        body,
        target,
        toLabel: to ? people[0].label : null,
        penerima: {
          createMany: { data: people.map((p) => ({ accessTokenId: p.id })) },
        },
      },
    });
    if (!this.config.get<string>('push.publicKey')) return null;
    // shortcut: all at once, fine for hundreds of devices; send in batches
    // from a queue beyond that.
    const subs = await this.subs(people.map((p) => p.id));
    const hasil = await Promise.all(
      subs.map((s) =>
        this.pengingat.push(
          s,
          { title, body, tag: 'kabar', url: `/${target}` },
          TTL,
        ),
      ),
    );
    const pushSent = hasil.filter(Boolean).length;
    await this.prisma.kabar.update({
      where: { id },
      data: { pushSent, pushFailed: hasil.length - pushSent },
    });
    return null;
  }

  /** Takes the bubble away; a notification can't be taken back. */
  async hapusBalon(id: string): Promise<null> {
    const { count } = await this.prisma.kabar.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: new Date() },
    });
    if (!count) throw new NotFoundException('kabar_not_found');
    return null;
  }

  /**
   * The newest message for this learner, or null once it is closed. Older
   * ones never come up after it, so messages don't pile up.
   */
  async saya(accessTokenId: string): Promise<KabarSayaDto | null> {
    const row = await this.prisma.kabarPenerima.findFirst({
      where: { accessTokenId, kabar: { removedAt: null } },
      orderBy: { kabar: { createdAt: 'desc' } },
      include: { kabar: true },
    });
    if (!row || row.closedAt) return null;
    const { id, title, body, target } = row.kabar;
    return { id, title, body, target: target as KabarTarget };
  }

  async tandai(
    accessTokenId: string,
    kabarId: string,
    closed: boolean,
  ): Promise<null> {
    const now = new Date();
    const mine = { accessTokenId, kabarId };
    await this.prisma.kabarPenerima.updateMany({
      where: { ...mine, seenAt: null },
      data: { seenAt: now },
    });
    if (closed)
      await this.prisma.kabarPenerima.updateMany({
        where: { ...mine, closedAt: null },
        data: { closedAt: now },
      });
    return null;
  }
}
