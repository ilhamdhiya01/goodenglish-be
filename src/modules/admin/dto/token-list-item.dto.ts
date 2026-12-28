import {
  LevelWire,
  MenuWire,
  RoleWire,
} from '../../../common/token/access-enums';

export type TokenStatus = 'active' | 'revoked' | 'expired';

// Never includes the plaintext token or its hash — only the visible prefix.
export class TokenListItemDto {
  id!: string;
  label!: string;
  tokenPrefix!: string;
  role!: RoleWire;
  menus!: MenuWire[];
  levels!: LevelWire[];
  maxDevices!: number;
  // Tanya AI questions per day; null = unlimited.
  aiDailyLimit!: number | null;
  // "Main peran" sessions per day; null = unlimited.
  roleplayDailyLimit!: number | null;
  // "Ngobrol Live" talks per week; null = unlimited.
  ngobrolWeeklyLimit!: number | null;
  requireExam!: boolean;
  timeZone!: string;
  activeDevices!: number;
  status!: TokenStatus;
  expiresAt!: Date | null;
  revokedAt!: Date | null;
  lastUsedAt!: Date | null;
  createdAt!: Date;
  // Google account linked for "Masuk dengan Google"; null = none.
  googleEmail!: string | null;
  // On "Coba gratis", running or over (see `status`); false once paid.
  trial!: boolean;

  constructor(partial: Partial<TokenListItemDto>) {
    Object.assign(this, partial);
  }
}

// The only response that ever carries the plaintext token: right after
// creation or regeneration. It can't be retrieved again later.
export class CreatedTokenDto {
  token!: string;
  item!: TokenListItemDto;

  constructor(partial: Partial<CreatedTokenDto>) {
    Object.assign(this, partial);
  }
}
