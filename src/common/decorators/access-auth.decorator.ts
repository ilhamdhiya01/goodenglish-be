import { applyDecorators, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { TokenSessionGuard } from '../guards/token-session.guard';
import { AdminOnly } from './admin-only.decorator';
import { EndedTrial } from './ended-trial.decorator';

// Mirrors critiq's @OrgAuth: verify the cookie's JWT, then re-check the
// session/token against the DB. `admin: true` additionally requires an ADMIN
// token. `endedTrial: true` also lets in a trial that is over (its "pilih
// paket" screen); every other expired token stays out.
export const AccessAuth = (
  options: { admin?: boolean; endedTrial?: boolean } = {},
) =>
  applyDecorators(
    UseGuards(AuthGuard('jwt'), TokenSessionGuard),
    AdminOnly(options.admin ?? false),
    EndedTrial(options.endedTrial ?? false),
  );
