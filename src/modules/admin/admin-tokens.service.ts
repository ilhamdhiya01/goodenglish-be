import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  LEVEL_WIRE,
  levelsFromWire,
  levelsToWire,
  MENU_WIRE,
  menusFromWire,
  menusToWire,
  ROLE_WIRE,
  roleToWire,
} from '../../common/token/access-enums';
import { generateAccessToken } from '../../common/token/access-token.util';
import { AccessToken, Prisma } from '../../generated/prisma/client';
import { progressKeyToWire, type ProgressMap } from '../progress/progress-keys';
import { roleplayWeeks, roleplayWeeksSince } from '../roleplay/roleplay-weeks';
import {
  CreateTokenDto,
  ROLEPLAY_DAILY_LIMIT_DEFAULT,
} from './dto/create-token.dto';
import {
  CreatedTokenDto,
  TokenListItemDto,
  TokenStatus,
} from './dto/token-list-item.dto';
import {
  RoleplayWeekDto,
  TokenSessionItemDto,
  TokenSummaryDto,
  ExamAttemptDto,
  ExamSectionDto,
  MistakeCategoryCountDto,
  PlacementResultDto,
} from './dto/token-summary.dto';
import { LearnerOverviewDto } from './dto/learner-overview.dto';
import { UpdateTokenDto } from './dto/update-token.dto';
import { learnerRow } from './learner-overview';
import { trialOf } from '../../common/coba.config';
import { dayIn, PILOT } from '../../common/pilot.config';

type TokenWithActive = AccessToken & { activeDevices: number };

// "Buku kesalahanku" (progress doc MISTAKES): an array in the first
// version, { v: 2, items } since. Old entries had no status (= active) and
// could repeat; the same wrong → correct pair counts once.
const normMistake = (s: unknown) =>
  typeof s === 'string'
    ? s
        .toLowerCase()
        .replace(/[‘’]/g, "'")
        .replace(/[^a-z0-9' ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
export const mistakeStats = (doc: unknown) => {
  const items: unknown[] = Array.isArray(doc)
    ? doc
    : doc &&
        typeof doc === 'object' &&
        Array.isArray((doc as { items?: unknown }).items)
      ? (doc as { items: unknown[] }).items
      : [];
  const seen = new Map<string, { status: string; category: string }>();
  items.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const m = raw as Record<string, unknown>;
    const key =
      typeof m.key === 'string'
        ? m.key
        : `${normMistake(m.wrong)}→${normMistake(m.correct)}`;
    if (!seen.has(key)) {
      seen.set(key, {
        status: typeof m.status === 'string' ? m.status : 'active',
        category: typeof m.category === 'string' ? m.category : 'kesalahan',
      });
    }
  });
  const all = [...seen.values()];
  const active = all.filter((m) => m.status === 'active');
  const byCat = new Map<string, number>();
  active.forEach((m) =>
    byCat.set(m.category, (byCat.get(m.category) ?? 0) + 1),
  );
  return {
    active: active.length,
    mastered: all.filter((m) => m.status === 'mastered').length,
    top: [...byCat.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([id, count]) => new MistakeCategoryCountDto({ id, count })),
  };
};

// Last time the learner saved progress. Closing a guide tour or changing a
// setting is not learning, so those docs don't count.
export const lastProgressAt = (
  docs: { key: string; updatedAt: Date }[],
): Date | null => {
  const times = docs
    .filter((d) => d.key !== 'GUIDE' && d.key !== 'PENGATURAN')
    .map((d) => d.updatedAt.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
};

// Tes penempatan + ujian akhir level (progress doc EXAM, written by the
// app): { placement, attempts: [{ level, date, sections, pct, passed }] }.
export const EXAM_ATTEMPTS_SHOWN = 10;
export const examStats = (doc: unknown) => {
  const d =
    doc && typeof doc === 'object' ? (doc as Record<string, unknown>) : {};
  const p =
    d.placement && typeof d.placement === 'object'
      ? (d.placement as Record<string, unknown>)
      : null;
  const rec =
    p?.recommended && typeof p.recommended === 'object'
      ? (p.recommended as Record<string, unknown>)
      : {};
  const placement =
    p && (p.status === 'done' || p.status === 'skipped')
      ? new PlacementResultDto({
          status: p.status,
          date: typeof p.date === 'string' ? p.date : null,
          level: typeof rec.level === 'string' ? rec.level : null,
          week: typeof rec.week === 'number' ? rec.week : null,
        })
      : null;
  const attempts = (Array.isArray(d.attempts) ? d.attempts : [])
    .filter(
      (a): a is Record<string, unknown> =>
        !!a &&
        typeof a === 'object' &&
        typeof (a as Record<string, unknown>).level === 'string' &&
        typeof (a as Record<string, unknown>).date === 'string',
    )
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, EXAM_ATTEMPTS_SHOWN)
    .map((a) => {
      const sections =
        a.sections && typeof a.sections === 'object'
          ? Object.entries(a.sections as Record<string, unknown>)
          : [];
      return new ExamAttemptDto({
        level: a.level as string,
        date: a.date as string,
        pct: typeof a.pct === 'number' ? a.pct : 0,
        passed: a.passed === true,
        sections: sections
          .filter(([, v]) => v && typeof v === 'object')
          .map(([section, v]) => {
            const x = v as Record<string, unknown>;
            return new ExamSectionDto({
              section,
              right: typeof x.right === 'number' ? x.right : 0,
              total: typeof x.total === 'number' ? x.total : 0,
            });
          }),
      });
    });
  return { placement, examAttempts: attempts };
};

@Injectable()
export class AdminTokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async list(): Promise<TokenListItemDto[]> {
    const tokens = await this.prisma.accessToken.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const counts = await this.activeDeviceCounts(tokens.map((t) => t.id));
    return tokens.map((t) =>
      this.toItem({ ...t, activeDevices: counts.get(t.id) ?? 0 }),
    );
  }

  async create(dto: CreateTokenDto): Promise<CreatedTokenDto> {
    const role = ROLE_WIRE[dto.role ?? 'learner'];
    this.assertLearnerHasAccess(role, dto.menus, dto.levels);

    const { plain, hash, prefix } = generateAccessToken();
    const token = await this.prisma.accessToken.create({
      data: {
        label: dto.label.trim(),
        tokenHash: hash,
        tokenPrefix: prefix,
        role,
        menus: menusFromWire(dto.menus),
        levels: levelsFromWire(dto.levels),
        maxDevices: dto.maxDevices,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        aiDailyLimit:
          dto.aiDailyLimit === undefined
            ? (this.config.get<number>('ai.dailyLimit') ?? 30)
            : dto.aiDailyLimit,
        roleplayDailyLimit:
          dto.roleplayDailyLimit === undefined
            ? ROLEPLAY_DAILY_LIMIT_DEFAULT
            : dto.roleplayDailyLimit,
        // Omitted = the column's default.
        ngobrolWeeklyLimit: dto.ngobrolWeeklyLimit,
        requireExam: dto.requireExam ?? false,
        timeZone: dto.timeZone ?? PILOT.defaultTimeZone,
      },
    });
    return new CreatedTokenDto({
      token: plain,
      item: this.toItem({ ...token, activeDevices: 0 }),
    });
  }

  async update(id: string, dto: UpdateTokenDto): Promise<TokenListItemDto> {
    const current = await this.findOrThrow(id);
    const role = dto.role ? ROLE_WIRE[dto.role] : current.role;
    const menus = dto.menus ? menusFromWire(dto.menus) : current.menus;
    const levels = dto.levels ? levelsFromWire(dto.levels) : current.levels;
    this.assertLearnerHasAccess(role, menusToWire(menus), levelsToWire(levels));

    const expiresAt =
      dto.expiresAt === undefined
        ? current.expiresAt
        : dto.expiresAt === null
          ? null
          : new Date(dto.expiresAt);

    // Demoting or expiring an admin must not leave the dashboard without one.
    const staysActiveAdmin =
      role === 'ADMIN' &&
      !current.revokedAt &&
      (!expiresAt || expiresAt > new Date());
    if (!staysActiveAdmin) await this.assertNotLastAdmin(current);

    const data: Prisma.AccessTokenUpdateInput = {
      role,
      menus,
      levels,
      expiresAt,
      ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
      ...(dto.maxDevices !== undefined ? { maxDevices: dto.maxDevices } : {}),
      ...(dto.aiDailyLimit !== undefined
        ? { aiDailyLimit: dto.aiDailyLimit }
        : {}),
      ...(dto.roleplayDailyLimit !== undefined
        ? { roleplayDailyLimit: dto.roleplayDailyLimit }
        : {}),
      ...(dto.ngobrolWeeklyLimit !== undefined
        ? { ngobrolWeeklyLimit: dto.ngobrolWeeklyLimit }
        : {}),
      ...(dto.requireExam !== undefined
        ? { requireExam: dto.requireExam }
        : {}),
      ...(dto.timeZone !== undefined ? { timeZone: dto.timeZone } : {}),
    };
    const token = await this.prisma.accessToken.update({ where: { id }, data });
    return this.withActiveDevices(token);
  }

  async revoke(id: string): Promise<TokenListItemDto> {
    const current = await this.findOrThrow(id);
    await this.assertNotLastAdmin(current);
    const now = new Date();
    const [token] = await this.prisma.$transaction([
      this.prisma.accessToken.update({
        where: { id },
        data: { revokedAt: current.revokedAt ?? now },
      }),
      // Signs every device out right away instead of waiting for the guard
      // to reject them one by one.
      this.prisma.tokenSession.updateMany({
        where: { accessTokenId: id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return this.withActiveDevices(token);
  }

  async activate(id: string): Promise<TokenListItemDto> {
    await this.findOrThrow(id);
    const token = await this.prisma.accessToken.update({
      where: { id },
      data: { revokedAt: null },
    });
    return this.withActiveDevices(token);
  }

  // "Reset devices": frees every slot so the owner can sign in again on new
  // devices. Progress is untouched.
  async resetSessions(id: string): Promise<TokenListItemDto> {
    const token = await this.findOrThrow(id);
    await this.prisma.tokenSession.updateMany({
      where: { accessTokenId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return this.toItem({ ...token, activeDevices: 0 });
  }

  // Unlinks the Google account (e.g. the owner lost it); the token stays.
  async unlinkGoogle(id: string): Promise<TokenListItemDto> {
    await this.findOrThrow(id);
    const token = await this.prisma.accessToken.update({
      where: { id },
      data: {
        googleSub: null,
        googleEmail: null,
        googlePicture: null,
        googleLinkedAt: null,
      },
    });
    return this.withActiveDevices(token);
  }

  // "Regenerate": the plaintext can't be shown again (only its hash is
  // stored), so issue a new one in place. Same id, so settings and progress
  // stay; every device on the old token is signed out.
  async regenerate(id: string): Promise<CreatedTokenDto> {
    await this.findOrThrow(id);
    const { plain, hash, prefix } = generateAccessToken();
    const [token] = await this.prisma.$transaction([
      this.prisma.accessToken.update({
        where: { id },
        data: { tokenHash: hash, tokenPrefix: prefix },
      }),
      this.prisma.tokenSession.updateMany({
        where: { accessTokenId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return new CreatedTokenDto({
      token: plain,
      item: this.toItem({ ...token, activeDevices: 0 }),
    });
  }

  // Deletes the token together with its sessions and progress (cascade).
  async remove(id: string): Promise<void> {
    const current = await this.findOrThrow(id);
    await this.assertNotLastAdmin(current);
    await this.prisma.accessToken.delete({ where: { id } });
  }

  async summary(id: string): Promise<TokenSummaryDto> {
    await this.findOrThrow(id);
    const now = new Date();
    const [docs, sessions, roleplay] = await Promise.all([
      this.prisma.progressDoc.findMany({ where: { accessTokenId: id } }),
      this.prisma.tokenSession.findMany({
        where: { accessTokenId: id },
        orderBy: { lastSeenAt: 'desc' },
        take: 20,
      }),
      this.prisma.roleplaySession.findMany({
        where: { accessTokenId: id, day: { gte: roleplayWeeksSince(now) } },
        select: { day: true, durationSec: true },
      }),
    ]);
    const byKey = new Map(docs.map((d) => [d.key, d.data]));
    const countKeys = (v: unknown) =>
      v && typeof v === 'object' ? Object.keys(v).length : 0;
    const mistakes = mistakeStats(byKey.get('MISTAKES'));
    const customDoc = byKey.get('CUSTOM');
    const custom: unknown[] = Array.isArray(customDoc) ? customDoc : [];

    return new TokenSummaryDto({
      knownCount: countKeys(byKey.get('KNOWN')),
      srsCount: countKeys(byKey.get('SRS')),
      ownSentenceCount: countKeys(byKey.get('OWN')),
      customWordCount: custom.length,
      // Cards saved while reading (Bacaan › Simpan ke Ulang).
      personalWordCount: custom.filter(
        (c) =>
          c &&
          typeof c === 'object' &&
          (c as { personal?: unknown }).personal === true,
      ).length,
      readingDoneCount: countKeys(
        (byKey.get('READING') as { done?: unknown } | undefined)?.done,
      ),
      mistakeActiveCount: mistakes.active,
      mistakeMasteredCount: mistakes.mastered,
      topMistakeCategories: mistakes.top,
      ...examStats(byKey.get('EXAM')),
      lastProgressAt: lastProgressAt(docs),
      sessions: sessions.map(
        (s) =>
          new TokenSessionItemDto({
            id: s.id,
            deviceLabel: s.deviceLabel,
            active: !s.revokedAt && s.expiresAt > now,
            createdAt: s.createdAt,
            lastSeenAt: s.lastSeenAt,
            expiresAt: s.expiresAt,
          }),
      ),
      roleplayWeeks: roleplayWeeks(roleplay, now).map(
        (w) => new RoleplayWeekDto(w),
      ),
    });
  }

  /** One learner's raw progress docs (the app's Progres page, read-only). */
  async progress(id: string): Promise<ProgressMap> {
    await this.findOrThrow(id);
    const docs = await this.prisma.progressDoc.findMany({
      where: { accessTokenId: id },
      select: { key: true, data: true },
    });
    const out: ProgressMap = {};
    for (const d of docs) out[progressKeyToWire(d.key)] = d.data;
    return out;
  }

  /**
   * "Ringkasan pelajar": every learner token with activity, streak and
   * retention. Reads only the small ACTIVITY, PLAN and LEVEL docs.
   */
  async learnersOverview(now = new Date()): Promise<LearnerOverviewDto[]> {
    const [tokens, docs] = await Promise.all([
      this.prisma.accessToken.findMany({
        where: { role: 'LEARNER' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.progressDoc.findMany({
        where: {
          key: { in: ['ACTIVITY', 'PLAN', 'LEVEL'] },
          accessToken: { role: 'LEARNER' },
        },
        select: { accessTokenId: true, key: true, data: true },
      }),
    ]);
    const byToken = new Map<string, Record<string, unknown>>();
    for (const d of docs) {
      const m = byToken.get(d.accessTokenId) ?? {};
      m[d.key] = d.data;
      byToken.set(d.accessTokenId, m);
    }
    return tokens.map((t) => {
      // The learner's own learning day (token time zone).
      const today = dayIn(now.getTime(), t.timeZone || PILOT.defaultTimeZone);
      const row = learnerRow(byToken.get(t.id) ?? {}, today);
      // Learning recorded in the activity log only: opening the app (which
      // refreshes lastUsedAt) is not learning, so it is shown apart.
      const lastActiveAt =
        row.lastActivityDay === null
          ? null
          : new Date(
              Math.min(
                (row.lastActivityDay + 1) * 86_400_000 - 1,
                now.getTime(),
              ),
            );
      return new LearnerOverviewDto({
        id: t.id,
        label: t.label,
        status: this.toItem({ ...t, activeDevices: 0 }).status,
        levels: levelsToWire(t.levels),
        menus: menusToWire(t.menus),
        level: row.level,
        tujuan: row.tujuan,
        lastActiveAt,
        lastOpenedAt: t.lastUsedAt,
        streak: row.streak,
        minutes7d: row.minutes7d,
        wordsThisWeek: row.wordsThisWeek,
        retention: row.retention,
        reviews28d: row.reviews28d,
      });
    });
  }

  // Used by the create-admin-token script for the very first admin.
  async createAdmin(label: string): Promise<CreatedTokenDto> {
    return this.create({
      label,
      role: 'admin',
      menus: Object.keys(MENU_WIRE) as CreateTokenDto['menus'],
      levels: Object.keys(LEVEL_WIRE) as CreateTokenDto['levels'],
      maxDevices: 5,
      // The owner's own token: no cap on Tanya AI, Main peran or Ngobrol Live.
      aiDailyLimit: null,
      roleplayDailyLimit: null,
      ngobrolWeeklyLimit: null,
    });
  }

  private async findOrThrow(id: string): Promise<AccessToken> {
    const token = await this.prisma.accessToken.findUnique({ where: { id } });
    if (!token) {
      throw new NotFoundException({ field: 'id', message: 'token_not_found' });
    }
    return token;
  }

  private assertLearnerHasAccess(
    role: AccessToken['role'],
    menus: unknown[],
    levels: unknown[],
  ) {
    if (role === 'ADMIN') return;
    // "ai" (the floating chat) and "roleplay" (a mode inside Skenario) are
    // not pages: a learner needs at least one tab.
    if (!menus.some((m) => m !== 'ai' && m !== 'roleplay')) {
      throw new UnprocessableEntityException({
        field: 'menus',
        message: 'menus_required',
      });
    }
    if (!levels.length) {
      throw new UnprocessableEntityException({
        field: 'levels',
        message: 'levels_required',
      });
    }
  }

  // Throws if `token` is currently the only usable admin token.
  private async assertNotLastAdmin(token: AccessToken) {
    const now = new Date();
    const isActiveAdmin =
      token.role === 'ADMIN' &&
      !token.revokedAt &&
      (!token.expiresAt || token.expiresAt > now);
    if (!isActiveAdmin) return;

    const others = await this.prisma.accessToken.count({
      where: {
        id: { not: token.id },
        role: 'ADMIN',
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (others === 0) {
      throw new UnprocessableEntityException({
        field: 'role',
        message: 'last_admin',
      });
    }
  }

  private async activeDeviceCounts(
    ids: string[],
  ): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.tokenSession.groupBy({
      by: ['accessTokenId'],
      where: {
        accessTokenId: { in: ids },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.accessTokenId, r._count._all]));
  }

  private async withActiveDevices(
    token: AccessToken,
  ): Promise<TokenListItemDto> {
    const counts = await this.activeDeviceCounts([token.id]);
    return this.toItem({ ...token, activeDevices: counts.get(token.id) ?? 0 });
  }

  private toItem(t: TokenWithActive): TokenListItemDto {
    const now = new Date();
    const status: TokenStatus = t.revokedAt
      ? 'revoked'
      : t.expiresAt && t.expiresAt <= now
        ? 'expired'
        : 'active';
    return new TokenListItemDto({
      id: t.id,
      label: t.label,
      tokenPrefix: t.tokenPrefix,
      role: roleToWire(t.role),
      menus: menusToWire(t.menus),
      levels: levelsToWire(t.levels),
      maxDevices: t.maxDevices,
      aiDailyLimit: t.aiDailyLimit,
      roleplayDailyLimit: t.roleplayDailyLimit,
      ngobrolWeeklyLimit: t.ngobrolWeeklyLimit,
      requireExam: t.requireExam,
      timeZone: t.timeZone,
      activeDevices: t.activeDevices,
      status,
      expiresAt: t.expiresAt,
      revokedAt: t.revokedAt,
      lastUsedAt: t.lastUsedAt,
      createdAt: t.createdAt,
      googleEmail: t.googleEmail,
      trial: !!trialOf(t),
    });
  }
}
