import { SetMetadata } from '@nestjs/common';

export const ENDED_TRIAL_KEY = 'endedTrial';

export const EndedTrial = (allowed: boolean) =>
  SetMetadata(ENDED_TRIAL_KEY, allowed);
