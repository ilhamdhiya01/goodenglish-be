import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import { AuthService } from './auth.service';
import { RedeemTokenDto } from './dto/redeem-token.dto';
import { SessionDto } from './dto/session.dto';
import { TrialSummaryDto } from './dto/trial-summary.dto';
import { GoogleOAuth } from './google-oauth';

const COOKIE_NAME = 'session';
// What this token may open, for the frontend's proxy.ts (lib/akses.ts): it
// redirects before a page is sent. Not a permission: every endpoint still
// checks the database.
const AKSES_COOKIE = 'akses';
const STATE_COOKIE = 'g_state';
// Where the last sign-in with Google ended: Android opens the callback a
// second time when it moves from the browser to the installed app.
const DONE_COOKIE = 'g_done';
const STATE_MS = 10 * 60 * 1000;
const DAY_MS = 86_400_000;
// Service errors the FE can name in a pop-up; anything else is google_failed.
const GOOGLE_CODES = new Set([
  'google_not_linked',
  'google_taken',
  'token_revoked',
  'token_expired',
  'device_limit',
  'trial_used',
  'trial_full',
]);

interface GoogleState {
  state: string;
  nonce: string;
  link: boolean;
  // From "Coba gratis": an unknown account starts a trial.
  trial: boolean;
  tokenId?: string;
  cb: string;
}

interface GoogleDone {
  state: string;
  url: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
    private readonly google: GoogleOAuth,
    private readonly jwtService: JwtService,
  ) {}

  private readonly logger = new Logger(AuthController.name);

  // SameSite=Lax (not critiq's None): in production the FE and BE share one
  // origin behind nginx (/ → Next, /api/v1 → Nest), and in local dev
  // localhost:3002 → localhost:3001 is still same-site (ports don't count),
  // so the cookie is sent either way without needing cross-site cookies.
  private cookieOptions(maxAge?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.getOrThrow<boolean>('session.secureCookie'),
      sameSite: 'lax',
      path: '/',
      ...(maxAge ? { maxAge } : {}),
    };
  }

  private setAkses(res: Response, s: SessionDto): void {
    const akses = {
      role: s.role,
      menus: s.menus,
      trialEnd: s.trial ? s.expiresAt : null,
    };
    res.cookie(
      AKSES_COOKIE,
      JSON.stringify(akses),
      this.cookieOptions(this.authService.sessionDays * DAY_MS),
    );
  }

  @Post('redeem')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Token accepted')
  async redeem(
    @Body() dto: RedeemTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    const { jwt, maxAgeMs, session } = await this.authService.redeem(
      dto.token,
      req.get('user-agent') ?? 'unknown device',
      req.cookies?.[COOKIE_NAME] as string | undefined,
    );
    res.cookie(COOKIE_NAME, jwt, this.cookieOptions(maxAgeMs));
    this.setAkses(res, session);
    return session;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @AccessAuth({ endedTrial: true })
  @ResponseMessage('Signed out')
  async logout(
    @CurrentAccess() access: AccessContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<null> {
    await this.authService.logout(access.sessionId);
    res.clearCookie(COOKIE_NAME, this.cookieOptions());
    res.clearCookie(AKSES_COOKIE, this.cookieOptions());
    return null;
  }

  @Get('me')
  @AccessAuth({ endedTrial: true })
  @ResponseMessage('Session retrieved successfully')
  me(
    @CurrentAccess() access: AccessContext,
    @Res({ passthrough: true }) res: Response,
  ): SessionDto {
    const session = this.authService.toSessionDto(access);
    // Again on every visit: an admin may have changed the token.
    this.setAkses(res, session);
    return session;
  }

  @Get('trial')
  @AccessAuth({ endedTrial: true })
  @ResponseMessage('Trial summary retrieved')
  trial(@CurrentAccess() access: AccessContext): Promise<TrialSummaryDto> {
    return this.authService.trialSummary(access.tokenId);
  }

  @Get('providers')
  @ResponseMessage('Providers retrieved')
  providers(): { google: boolean } {
    return { google: this.google.enabled };
  }

  // Sign in: redirect to Google; the callback opens a session. `coba=1` is
  // "Coba gratis": an account without a token starts a trial.
  @Get('google/start')
  googleStart(
    @Query('cb') cb: string | undefined,
    @Query('coba') coba: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    if (!this.google.enabled) return this.toFe(res, '/access', 'google_failed');
    // www.<host> has its own cookies: move to the host Google returns to,
    // or g_state is set on one host and read on the other.
    const home = new URL(this.google.redirectUri);
    if (req.hostname === `www.${home.hostname}`)
      return res.redirect(`${home.origin}${req.originalUrl}`);
    this.toGoogle(res, {
      link: false,
      trial: coba === '1',
      cb: (cb ?? '').slice(0, 300),
    });
  }

  // Link the signed-in token to the Google account chosen next.
  @Get('google/link')
  @AccessAuth()
  googleLinkStart(
    @CurrentAccess() access: AccessContext,
    @Res() res: Response,
  ): void {
    if (!this.google.enabled) return this.toFe(res, '/plan', 'google_failed');
    this.toGoogle(res, {
      link: true,
      trial: false,
      tokenId: access.tokenId,
      cb: '',
    });
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const raw = req.cookies?.[STATE_COOKIE] as string | undefined;
    res.clearCookie(STATE_COOKIE, this.cookieOptions());
    let saved: GoogleState;
    try {
      saved = this.jwtService.verify<GoogleState>(raw ?? '');
    } catch {
      const url = this.doneUrl(req, state);
      return url
        ? res.redirect(url)
        : this.toFe(res, '/access', 'google_failed');
    }
    const back = saved.link ? '/plan' : '/access';
    const finish = (path: string, google: string, cb?: string) => {
      const url = this.feUrl(path, google, cb);
      const done: GoogleDone = { state: saved.state, url };
      res.cookie(
        DONE_COOKIE,
        this.jwtService.sign(done, { expiresIn: STATE_MS / 1000 }),
        this.cookieOptions(STATE_MS),
      );
      res.redirect(url);
    };
    // "Coba gratis" starts on the landing page: back to that spot.
    if (error === 'access_denied')
      return finish(saved.trial ? '/#coba' : back, 'google_cancelled');
    if (!code || !state || state !== saved.state)
      return this.toFe(res, back, 'google_failed');
    try {
      const id = await this.google.identity(code, saved.nonce);
      if (saved.link) {
        await this.authService.googleLink(saved.tokenId!, id);
        return finish('/plan', 'linked');
      }
      const device = req.get('user-agent') ?? 'unknown device';
      const current = req.cookies?.[COOKIE_NAME] as string | undefined;
      const { jwt, maxAgeMs, session, isNew } = saved.trial
        ? await this.authService.googleTrial(id, device, current)
        : {
            ...(await this.authService.googleLogin(id, device, current)),
            isNew: false,
          };
      res.cookie(COOKIE_NAME, jwt, this.cookieOptions(maxAgeMs));
      this.setAkses(res, session);
      finish('/access', 'ok', isNew ? '/coba/mulai' : saved.cb);
    } catch (e) {
      const msg = e instanceof HttpException ? this.codeOf(e) : '';
      if (!GOOGLE_CODES.has(msg)) this.logger.warn(`google: ${String(e)}`);
      finish(back, GOOGLE_CODES.has(msg) ? msg : 'google_failed');
    }
  }

  @Delete('google')
  @AccessAuth()
  @ResponseMessage('Google unlinked')
  async googleUnlink(@CurrentAccess() access: AccessContext): Promise<null> {
    await this.authService.googleUnlink(access.tokenId);
    return null;
  }

  private toGoogle(res: Response, s: Omit<GoogleState, 'state' | 'nonce'>) {
    const state = randomBytes(16).toString('hex');
    const nonce = randomBytes(16).toString('hex');
    const jwt = this.jwtService.sign(
      { ...s, state, nonce } satisfies GoogleState,
      {
        expiresIn: STATE_MS / 1000,
      },
    );
    res.cookie(STATE_COOKIE, jwt, this.cookieOptions(STATE_MS));
    res.redirect(this.google.authUrl(state, nonce));
  }

  /** The same callback address again: where it ended the first time. */
  private doneUrl(req: Request, state?: string): string | null {
    try {
      const done = this.jwtService.verify<GoogleDone>(
        (req.cookies?.[DONE_COOKIE] as string | undefined) ?? '',
      );
      return state && done.state === state ? done.url : null;
    } catch {
      return null;
    }
  }

  private toFe(res: Response, path: string, google: string) {
    res.redirect(this.feUrl(path, google));
  }

  // Only FE_URL + a fixed path; the FE checks callbackUrl with safeCallback.
  private feUrl(path: string, google: string, cb?: string): string {
    const url = new URL(path, this.configService.getOrThrow<string>('feUrl'));
    url.searchParams.set('google', google);
    if (cb) url.searchParams.set('callbackUrl', cb);
    return url.toString();
  }

  private codeOf(e: HttpException): string {
    const body = e.getResponse();
    return typeof body === 'object' && body && 'message' in body
      ? String(body.message)
      : '';
  }
}
