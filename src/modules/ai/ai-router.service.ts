import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GenerateContentParameters, GoogleGenAI } from '@google/genai';
import { AiSettingsService, type OllamaSettings } from './ai-settings.service';
import { createGemini } from './gemini.client';
import { createOllama } from './ollama.client';

// Which model answers: Gemini (key and model from Admin › Tanya AI), and the
// Ollama model (OLLAMA_URL, a Mac at home) only when Gemini fails. One place
// for Tanya AI, the JSON features and Main peran. Failures are remembered in
// memory: this backend runs as a single process.

/** A request without its model: the model goes with the client picked. */
export type AiParams = Omit<GenerateContentParameters, 'model'>;

// After a failure, that model is skipped for this long, then tried again.
const DOWN_FOR_MS = 60_000;

type Via = 'gemini' | 'ollama';
type Route = { via: Via; client: GoogleGenAI; model: string };

const NAME: Record<Via, string> = { gemini: 'Gemini', ollama: 'Ollama' };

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

// Rejects after `ms` and aborts `ctl`, so the request itself is cancelled.
const withTimeout = <T>(
  work: () => Promise<T>,
  ms: number,
  ctl: AbortController,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`no answer within ${ms} ms`));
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
   * Tanya AI. With two models, each gets firstTextMs to start answering; a
   * failure before any text is asked again once on the other. Once text has
   * flowed, a failure is not repeated (the learner would see it twice).
   */
  async stream(
    params: AiParams,
    signal?: AbortSignal,
  ): Promise<AsyncGenerator<{ text?: string }>> {
    const routes = await this.routes();
    const o = this.settings.ollama();
    const ask = (r: Route, abortSignal?: AbortSignal) =>
      r.client.models.generateContentStream({
        ...params,
        model: r.model,
        config: { ...params.config, abortSignal },
      });
    // One model only: no one to hand over to, so no limit (as before).
    if (routes.length === 1 || !o) return ask(routes[0], signal);

    for (const [i, route] of routes.entries()) {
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
          o.firstTextMs,
          ctl,
        );
        this.switchTo(route.via);
        return this.rest(route.via, first, start, signal);
      } catch (err) {
        ctl.abort();
        if (signal?.aborted) throw err;
        if (!this.failed(route.via, err) || i === routes.length - 1) throw err;
      }
    }
    throw unavailable(); // not reached: the loop returns or throws
  }

  /**
   * JSON features and Main peran: one answer within `timeoutMs`. With two
   * models, the first gets its share of it and the other what is left.
   * `geminiOnly`: long answers (materials, summaries) never go to Ollama.
   */
  async generate(
    params: AiParams,
    opts: { timeoutMs: number; geminiOnly?: boolean },
  ): Promise<string | undefined> {
    const start = Date.now();
    if (opts.geminiOnly) {
      const gemini = await this.geminiRoute();
      if (!gemini) throw unavailable();
      return this.call(gemini, params, opts.timeoutMs);
    }
    const routes = await this.routes();
    const o = this.settings.ollama();
    if (routes.length === 1 || !o)
      return this.call(routes[0], params, opts.timeoutMs);

    const [first, second] = routes;
    try {
      const text = await this.call(
        first,
        params,
        Math.round(opts.timeoutMs * (1 - o.timeShare)),
      );
      this.switchTo(first.via);
      return text;
    } catch (err) {
      if (!this.failed(first.via, err)) throw err;
      const text = await this.call(
        second,
        params,
        opts.timeoutMs - (Date.now() - start),
      ).catch((e: unknown) => {
        this.failed(second.via, e);
        throw e;
      });
      this.logger.log(
        `${NAME[second.via]} menjawab (JSON): total ${Date.now() - start} ms`,
      );
      this.switchTo(second.via);
      return text;
    }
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

  // The models to ask, in order: Gemini first, unless it failed within the
  // last DOWN_FOR_MS and Ollama didn't.
  private async routes(): Promise<Route[]> {
    const o = this.settings.ollama();
    const gemini = await this.geminiRoute();
    const routes = [gemini, o && this.ollamaRoute(o)].filter(
      (r): r is Route => !!r,
    );
    if (!routes.length) throw unavailable();
    const isDown = (r: Route) => (this.down[r.via] ?? 0) > Date.now();
    return isDown(routes[0]) && routes[1] && !isDown(routes[1])
      ? [routes[1], routes[0]]
      : routes;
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

  private async geminiRoute(): Promise<Route | null> {
    const active = await this.settings.active();
    if (!active) return null;
    if (this.gemini?.apiKey !== active.apiKey)
      this.gemini = {
        apiKey: active.apiKey,
        client: createGemini(active.apiKey),
      };
    return { via: 'gemini', client: this.gemini.client, model: active.model };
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
