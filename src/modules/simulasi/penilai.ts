import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThinkingLevel, type Part } from '@google/genai';
import type { AccessContext } from '../../common/types/access-context';
import { Menu } from '../../generated/prisma/enums';
import { AiQuotaService } from '../ai/ai-quota.service';
import { GeminiJsonService } from '../ai/gemini-json.service';

// nginx waits 60 s by default, Cloudflare about 100 s: answer before them.
export const WRITING_TIMEOUT_MS = 50_000;
export const SPEAKING_TIMEOUT_MS = 85_000;

// What every test's scorer shares: one Gemini call that takes one question off
// the Tanya AI daily quota (refunded when the call fails). Gemini only: Ollama
// can't hear audio, and two models would not score alike.
@Injectable()
export abstract class Penilai {
  constructor(
    private readonly gemini: GeminiJsonService,
    private readonly quota: AiQuotaService,
  ) {}

  protected assertMenu(access: AccessContext): void {
    if (!access.menus.includes(Menu.SIMULASI))
      throw new ForbiddenException({
        field: '',
        message: 'simulasi_not_allowed',
      });
    // The scores come from the AI, which "Basic" is sold without.
    if (!access.menus.includes(Menu.AI))
      throw new ForbiddenException({ field: '', message: 'ai_not_allowed' });
  }

  /** `baca` turns the model's text into a result, or null when it is not
   * usable; that counts as a failed call. */
  protected async tanya<T>(
    access: AccessContext,
    instruksi: string,
    parts: Part[],
    skema: object,
    timeoutMs: number,
    baca: (raw: string | undefined) => T | null,
  ): Promise<T> {
    // 503 before touching the quota
    if (!(await this.gemini.hasGemini()))
      throw new ServiceUnavailableException({
        field: '',
        message: 'ai_unavailable',
      });
    await this.quota.consume(access.tokenId, access.aiDailyLimit);
    try {
      const raw = await this.gemini.generate(
        instruksi,
        [{ role: 'user', parts }],
        skema,
        {
          thinking: ThinkingLevel.MEDIUM,
          // Thinking counts toward this too.
          maxOutputTokens: 8192,
          temperature: 0,
          timeoutMs,
          geminiOnly: true,
        },
      );
      const hasil = baca(raw);
      if (!hasil) throw new Error('unusable score answer');
      return hasil;
    } catch (err) {
      await this.quota.refund(access.tokenId);
      throw this.gemini.failed(err);
    }
  }
}
