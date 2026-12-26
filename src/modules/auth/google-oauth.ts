import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string | null;
  // Profile photo URL; null when Google gives none.
  picture: string | null;
}

interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

// "Masuk dengan Google" over the server-side redirect flow (no Google script
// in the app). Off until the three GOOGLE_* variables are set.
@Injectable()
export class GoogleOAuth {
  private readonly client: OAuth2Client | null;
  private readonly clientId: string;
  readonly redirectUri: string;

  constructor(config: ConfigService) {
    const g = config.get<GoogleConfig>('google');
    this.clientId = g?.clientId ?? '';
    this.redirectUri = g?.redirectUri ?? '';
    this.client =
      g?.clientId && g.clientSecret && g.redirectUri
        ? new OAuth2Client({
            clientId: g.clientId,
            clientSecret: g.clientSecret,
            redirectUri: g.redirectUri,
          })
        : null;
  }

  get enabled(): boolean {
    return !!this.client;
  }

  authUrl(state: string, nonce: string): string {
    const url = new URL(
      this.client!.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        state,
        prompt: 'select_account',
        access_type: 'online',
      }),
    );
    url.searchParams.set('nonce', nonce);
    return url.toString();
  }

  /** Trades the callback's code for the verified account. */
  async identity(code: string, nonce: string): Promise<GoogleIdentity> {
    const { tokens } = await this.client!.getToken(code);
    if (!tokens.id_token) throw new Error('google: no id_token');
    const ticket = await this.client!.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.clientId,
    });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || p.email_verified !== true || p.nonce !== nonce)
      throw new Error('google: unverified account or nonce mismatch');
    return {
      sub: p.sub,
      email: p.email,
      name: p.name ?? null,
      picture: p.picture ?? null,
    };
  }
}
