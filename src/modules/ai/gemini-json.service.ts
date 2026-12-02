import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ThinkingLevel, type Content } from '@google/genai';
import { AiRouterService } from './ai-router.service';

export interface GeminiJsonOptions {
  thinking?: ThinkingLevel;
  timeoutMs?: number;
  maxOutputTokens?: number;
  temperature?: number;
  /** Long answers (materials) never go to Ollama. */
  geminiOnly?: boolean;
}

// One JSON-schema call with the model AiRouterService picks (Ollama while it
// is up, else the Gemini key and model from Admin › Tanya AI). Used by the
// features that need structured output. Callers parse and validate `text`.
@Injectable()
export class GeminiJsonService {
  private readonly logger = new Logger(GeminiJsonService.name);

  constructor(private readonly ai: AiRouterService) {}

  /** 503 ai_unavailable when no model is set up; call before other work. */
  async client(): Promise<void> {
    await this.ai.assertAvailable();
  }

  /** A Gemini key is saved (needed for geminiOnly calls). */
  hasGemini(): Promise<boolean> {
    return this.ai.hasGemini();
  }

  generate(
    systemInstruction: string,
    contents: Content[],
    schema: object,
    opts: GeminiJsonOptions = {},
  ): Promise<string | undefined> {
    return this.ai.generate(
      {
        contents,
        config: {
          systemInstruction,
          maxOutputTokens: opts.maxOutputTokens ?? 4096,
          temperature: opts.temperature ?? 0.7,
          thinkingConfig: { thinkingLevel: opts.thinking ?? ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
        },
      },
      { timeoutMs: opts.timeoutMs ?? 45_000, geminiOnly: opts.geminiOnly },
    );
  }
  /** Our own HttpExceptions pass through; anything else is 502 ai_failed. */
  failed(err: unknown): HttpException {
    if (err instanceof HttpException) return err;
    this.logger.error(err instanceof Error ? err.message : err);
    return new BadGatewayException({ field: '', message: 'ai_failed' });
  }
}
