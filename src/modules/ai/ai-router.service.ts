import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GenerateContentParameters, GoogleGenAI } from '@google/genai';
import { AiSettingsService, type OllamaSettings } from './ai-settings.service';
import { createGemini } from './gemini.client';
import { createOllama } from './ollama.client';

// Which model answers: Gemini (key and model from Admin › Tanya AI), then a
// spare Gemini model on the same key, and the Ollama model (OLLAMA_URL, a Mac
// at home) only when both fail. One place
// for Tanya AI, the JSON features and Main peran. Failures are remembered in
// memory: this backend runs as a single process.

/** A request without its model: the model goes with the client picked. */
export type AiParams = Omit<GenerateContentParameters, 'model'>;

// After a failure, that model is skipped for this long, then tried again.
const DOWN_FOR_MS = 60_000;

// The spare is the first of these that isn't the model from Admin. Free
// questions per day are counted per model, so it still answers when the other
// has none left (500 a day each, Dec 2026).
const SPARE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
// Less time than this is not worth another request.
const MIN_LEFT_MS = 1_000;

type Via = 'gemini' | 'spare' | 'ollama';
type Route = { via: Via; client: GoogleGenAI; model: string };

const NAME: Record<Via, string> = {
  gemini: 'Gemini',
  spare: 'Gemini cadangan',
  ollama: 'Ollama',
};

const unavailable = () =>
  new ServiceUnavailableException({ field: '', message: 'ai_unavailable' });

// For logs: the error's message only, never a prompt or an answer.
const reason = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 120);

// 400 is the request itself (a blocked or malformed prompt): the other model
// would get the same request, so it is not a reason to switch. A wrong key
// also answers 400, and should switch.
const worthSwitching = (err: unknown) =>
  (err as { status?: number }).status !== 400 ||
  /API[ _]key not valid|API_KEY_INVALID/i.test(reason(err));

class NoAnswerError extends Error {}

// Rejects after `ms` and aborts `ctl`, so the request itself is cancelled.
// Without `ms` it waits as long as it takes.
const withTimeout = <T>(
  work: () => Promise<T>,
  ms: number | undefined,
  ctl: AbortController,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer =
      ms === undefined
        ? undefined
        : setTimeout(() => {
            reject(new NoAnswerError(`no answer within ${ms} ms`));
            ctl.abort();
          }, ms);
    work()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });

// Aborted when the learner leaves (`signal`) or when we give up ourselves.
const linked = (signal?: AbortSignal) => {
  const ctl = new AbortController();
  if (signal?.aborted) ctl.abort();
  else signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  return ctl;
};

@Injectable()
export class AiRouterService {
  private readonly logger = new Logger(AiRouterService.name);
  private gemini: { apiKey: string; client: GoogleGenAI } | null = null;
  private ollama: { key: string; client: GoogleGenAI } | null = null;
  private down: Partial<Record<Via, number>> = {};
  private lastVia: Via = 'gemini';

  constructor(private readonly settings: AiSettingsService) {}

  /** 503 ai_unavailable when neither Ollama nor a Gemini key is set up. */
  async assertAvailable(): Promise<void> {
    if (this.settings.ollama()) return;
    if (!(await this.settings.active())) throw unavailable();
  }

  async hasGemini(): Promise<boolean> {
    return !!(await this.settings.active());
  }

  /**
   * Tanya AI. A failure before any text is asked again on the next model. With
   * Ollama behind them, each gets firstTextMs to start answering; without it
   * there is no limit. Once text has flowed, a failure is not repeated (the
   * learner would see it twice).
   */
  async stream(
    params: AiParams,
    signal?: AbortSignal,
  ): Promise<AsyncGenerator<{ text?: string }>> {
    const routes = await this.routes();
    const firstTextMs = this.settings.ollama()?.firstTextMs;
    const ask = (r: Route, abortSignal?: AbortSignal) =>
      r.client.models.generateContentStream({
        ...params,
        model: r.model,
        config: { ...params.config, abortSignal },
      });
    // Ollama only: no one to hand over to, so no limit.
    if (routes.length === 1) return ask(routes[0], signal);

    let error: unknown;
    let googleSlow = false;
    for (const route of routes) {
      // The learner has waited firstTextMs already: not again on Google.
      if (googleSlow && route.via !== 'ollama') continue;
      const ctl = linked(signal);
      const start = Date.now();
      try {
        const first = await withTimeout(
          async () => {
            const it = (await ask(route, ctl.signal))[Symbol.asyncIterator]();
            const r = await it.next();
            if (r.done) throw new Error('empty answer');
            return { it, r };
          },
          firstTextMs,
          ctl,
        );
        this.switchTo(route.via);
        return this.rest(route.via, first, start, signal);
      } catch (err) {
        ctl.abort();
        if (signal?.aborted || !this.failed(route.via, err)) throw err;
        error = err;
        googleSlow ||= route.via !== 'ollama' && err instanceof NoAnswerError;
      }
    }
    throw error;
  }

  /**
   * JSON features and Main peran: one answer within `timeoutMs`, whoever gives
   * it. Ollama's share of that time is kept free until its turn.
   * `geminiOnly`: long answers (materials, summaries) never go to Ollama.
   */
  async generate(
    params: AiParams,
    opts: { timeoutMs: number; geminiOnly?: boolean },
  ): Promise<string | undefined> {
    const start = Date.now();
    const routes = (await this.routes()).filter(
      (r) => !opts.geminiOnly || r.via !== 'ollama',
    );
    const o = routes.some((r) => r.via === 'ollama') && this.settings.ollama();
    const kept = o ? Math.round(opts.timeoutMs * o.timeShare) : 0;

    let error: unknown = unavailable();
    for (const [i, route] of routes.entries()) {
      const left = opts.timeoutMs - (Date.now() - start);
      const ms = i === routes.length - 1 ? left : left - kept;
      if (ms < MIN_LEFT_MS) continue;
      try {
        const text = await this.call(route, params, ms);
        if (i > 0)
          this.logger.log(
            `${NAME[route.via]} menjawab (JSON): total ${Date.now() - start} ms`,
          );
        this.switchTo(route.via);
        return text;
      } catch (err) {
        if (!this.failed(route.via, err)) throw err;
        error = err;
      }
    }
    throw error;
  }

  // The rest of a streamed answer; a failure here marks the model down.
  private rest(
    via: Via,
    first: {
      it: AsyncIterator<{ text?: string }>;
      r: IteratorResult<{ text?: string }>;
    },
    start: number,
    signal?: AbortSignal,
  ) {
    const logger = this.logger;
    const markDown = (why: string) => this.markDown(via, why);
    return (async function* () {
      try {
        yield first.r.value;
        for (let n = await first.it.next(); !n.done; n = await first.it.next())
          yield n.value;
        if (via === 'ollama')
          logger.log(`Ollama menjawab: total ${Date.now() - start} ms`);
      } catch (err) {
        if (!signal?.aborted)
          markDown(`gagal di tengah jawaban (${reason(err)})`);
        throw err;
      }
    })();
  }

  private async call(
    route: Route,
    params: AiParams,
    ms: number,
  ): Promise<string | undefined> {
    const ctl = new AbortController();
    const res = await withTimeout(
      () =>
        route.client.models.generateContent({
          ...params,
          model: route.model,
          config: { ...params.config, abortSignal: ctl.signal },
        }),
      ms,
      ctl,
    );
    return res.text;
  }

  // The models to ask, in order; those that failed within the last DOWN_FOR_MS
  // go last.
  private async routes(): Promise<Route[]> {
    const o = this.settings.ollama();
    const routes = [
      ...(await this.geminiRoutes()),
      ...(o ? [this.ollamaRoute(o)] : []),
    ];
    if (!routes.length) throw unavailable();
    const isDown = (r: Route) => (this.down[r.via] ?? 0) > Date.now();
    return [...routes.filter((r) => !isDown(r)), ...routes.filter(isDown)];
  }

  // A model failed before answering: false when it isn't a reason to switch.
  private failed(via: Via, err: unknown): boolean {
    if (!worthSwitching(err)) return false;
    this.markDown(via, reason(err));
    return true;
  }

  private markDown(via: Via, why: string) {
    this.down[via] = Date.now() + DOWN_FOR_MS;
    this.logger.warn(`${NAME[via]} gagal: ${why}`);
  }

  // The model from Admin and its spare; none without a key.
  private async geminiRoutes(): Promise<Route[]> {
    const active = await this.settings.active();
    if (!active) return [];
    if (this.gemini?.apiKey !== active.apiKey)
      this.gemini = {
        apiKey: active.apiKey,
        client: createGemini(active.apiKey),
      };
    const { client } = this.gemini;
    return [
      { via: 'gemini', client, model: active.model },
      {
        via: 'spare',
        client,
        model: SPARE_MODELS.find((m) => m !== active.model)!,
      },
    ];
  }

  private ollamaRoute(o: OllamaSettings): Route {
    const key = `${o.url}|${o.think}`;
    if (this.ollama?.key !== key)
      this.ollama = { key, client: createOllama(o.url, o.think) };
    return { via: 'ollama', client: this.ollama.client, model: o.model };
  }

  // One line each time the answering model changes.
  private switchTo(via: Via) {
    if (this.lastVia === via) return;
    this.lastVia = via;
    this.logger.log(`Jalur AI → ${NAME[via]}`);
  }
}
