import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AccessToken } from '../../generated/prisma/client';
import { Level, Menu } from '../../generated/prisma/enums';
import {
  levelsToWire,
  menusToWire,
  roleToWire,
} from '../../common/token/access-enums';
import { hashAccessToken } from '../../common/token/access-token.util';
import {
  AccessContext,
  SessionJwtPayload,
} from '../../common/types/access-context';
import { SessionDto } from './dto/session.dto';
import type { GoogleIdentity } from './google-oauth';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RedeemResult {
  jwt: string;
  maxAgeMs: number;
  session: SessionDto;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  get sessionDays(): number {
    return this.configService.getOrThrow<number>('session.days');
  }

  private get pushKey(): string {
    return this.configService.getOrThrow<string>('push.publicKey');
  }

  /**
   * Exchanges a plaintext access token for a device session. `currentJwt` is
   * the cookie this browser already has, if any: re-entering the same token
   * on the same device replaces that session instead of using up another
   * device slot.
   */
  async redeem(
    plain: string,
    deviceLabel: string,
    currentJwt?: string,
  ): Promise<RedeemResult> {
    const token = await this.prisma.accessToken.findUnique({
      where: { tokenHash: hashAccessToken(plain) },
    });
    if (!token) {
      throw new UnauthorizedException({
        field: 'token',
        message: 'invalid_token',
      });
    }
    return this.openSession(token, deviceLabel, currentJwt);
  }

  /** "Masuk dengan Google": the token linked to this account, same checks. */
  async googleLogin(
    id: GoogleIdentity,
    deviceLabel: string,
    currentJwt?: string,
  ): Promise<RedeemResult> {
    const token = await this.prisma.accessToken.findUnique({
      where: { googleSub: id.sub },
    });
    if (!token) {
      throw new UnauthorizedException({
        field: 'google',
        message: 'google_not_linked',
      });
    }
    // Keeps the avatar in step with the account's current photo.
    const fresh =
      token.googlePicture === id.picture
        ? token
        : await this.prisma.accessToken.update({
            where: { id: token.id },
            data: { googlePicture: id.picture },
          });
    return this.openSession(fresh, deviceLabel, currentJwt);
  }

  /** Links a Google account to the signed-in token (one account, one token). */
  async googleLink(tokenId: string, id: GoogleIdentity): Promise<void> {
    const owner = await this.prisma.accessToken.findUnique({
      where: { googleSub: id.sub },
    });
    if (owner && owner.id !== tokenId) {
      throw new ConflictException({
        field: 'google',
        message: 'google_taken',
      });
    }
    await this.prisma.accessToken.update({
      where: { id: tokenId },
      data: {
        googleSub: id.sub,
        googleEmail: id.email,
        googlePicture: id.picture,
        googleLinkedAt: new Date(),
      },
    });
  }

  async googleUnlink(tokenId: string): Promise<void> {
    await this.prisma.accessToken.update({
      where: { id: tokenId },
      data: {
        googleSub: null,
        googleEmail: null,
        googlePicture: null,
        googleLinkedAt: null,
      },
    });
  }

  private async openSession(
    token: AccessToken,
    deviceLabel: string,
    currentJwt?: string,
  ): Promise<RedeemResult> {
    const now = new Date();
    if (token.revokedAt) {
      throw new ForbiddenException({
        field: 'token',
        message: 'token_revoked',
      });
    }
    if (token.expiresAt && token.expiresAt <= now) {
      throw new ForbiddenException({
        field: 'token',
        message: 'token_expired',
      });
    }

    const previousSessionId = await this.sessionIdFromJwt(currentJwt);
    const expiresAt = new Date(now.getTime() + this.sessionDays * DAY_MS);

    const session = await this.prisma.$transaction(async (tx) => {
      // Sign-ins of one token wait for each other here, so two at once
      // can't both count a free device slot and both take it.
      await tx.$queryRaw`SELECT 1 FROM access_tokens WHERE id = ${token.id} FOR UPDATE`;
      if (previousSessionId) {
        await tx.tokenSession.updateMany({
          where: {
            id: previousSessionId,
            accessTokenId: token.id,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      }

      const active = await tx.tokenSession.count({
        where: {
          accessTokenId: token.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
      });
      if (active >= token.maxDevices) {
        throw new ConflictException({
          field: 'token',
          message: 'device_limit',
        });
      }

      await tx.accessToken.update({
        where: { id: token.id },
        data: { lastUsedAt: now },
      });
      return tx.tokenSession.create({
        data: {
          accessTokenId: token.id,
          deviceLabel: deviceLabel.slice(0, 120),
          expiresAt,
        },
      });
    });

    const payload: SessionJwtPayload = { sub: session.id, tokenId: token.id };
    const jwt = await this.jwtService.signAsync(payload, {
      expiresIn: `${this.sessionDays}d`,
    });

    const isAdmin = token.role === 'ADMIN';
    return {
      jwt,
      maxAgeMs: this.sessionDays * DAY_MS,
      session: new SessionDto({
        tokenId: token.id,
        label: token.label,
        role: roleToWire(token.role),
        // Admins always get everything, even if the stored arrays are empty.
        menus: menusToWire(isAdmin ? Object.values(Menu) : token.menus),
        levels: levelsToWire(isAdmin ? Object.values(Level) : token.levels),
        expiresAt: token.expiresAt,
        requireExam: token.requireExam,
        timeZone: token.timeZone,
        googleEmail: token.googleEmail,
        googlePicture: token.googlePicture,
        pushKey: this.pushKey,
      }),
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.tokenSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  toSessionDto(access: AccessContext): SessionDto {
    return new SessionDto({
      tokenId: access.tokenId,
      label: access.label,
      role: roleToWire(access.role),
      menus: menusToWire(access.menus),
      levels: levelsToWire(access.levels),
      expiresAt: access.expiresAt,
      requireExam: access.requireExam,
      timeZone: access.timeZone,
      googleEmail: access.googleEmail,
      googlePicture: access.googlePicture,
      pushKey: this.pushKey,
    });
  }

  // An invalid/expired cookie just means "no previous session to replace".
  private async sessionIdFromJwt(jwt?: string): Promise<string | null> {
    if (!jwt) return null;
    try {
      const payload = await this.jwtService.verifyAsync<SessionJwtPayload>(jwt);
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }
}
