import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GenerateContentParameters, GoogleGenAI } from '@google/genai';
import { AiSettingsService, type OllamaSettings } from './ai-settings.service';
import { createGemini } from './gemini.client';
import { createOllama } from './ollama.client';

// Which model answers: Ollama (OLLAMA_URL, a Mac at home) while it is up and
// has its model loaded, otherwise Gemini with the key and model saved in
// Admin › Tanya AI. One place for Tanya AI, the JSON features and Main peran.
// Health lives in memory: this backend runs as a single process.

/** A request without its model: the model goes with the client picked. */
export type AiParams = Omit<GenerateContentParameters, 'model'>;

const PS_TIMEOUT_MS = 2_000;
const HEALTHY_FOR_MS = 30_000;
const UNHEALTHY_FOR_MS = 15_000;
// Loading a model can take a while; the flag must not stay stuck forever.
const WARM_TIMEOUT_MS = 5 * 60_000;

type Route =
  | { via: 'gemini'; client: GoogleGenAI; model: string }
  | { via: 'ollama'; client: GoogleGenAI; model: string; o: OllamaSettings };

const unavailable = () =>
  new ServiceUnavailableException({ field: '', message: 'ai_unavailable' });

// For logs: the error's message only, never a prompt or an answer.
const reason = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 120);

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
  private health: { ok: boolean; at: number; why: string } | null = null;
  private checking: Promise<boolean> | null = null;
  private warming = false;
  private lastVia: Route['via'] | null = null;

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
   * Tanya AI. On Ollama, a failure or no text within firstTextMs is asked
   * again once on Gemini; once text has flowed, a failure is not repeated
   * (the learner would see the answer twice).
   */
  async stream(
    params: AiParams,
    signal?: AbortSignal,
  ): Promise<AsyncGenerator<{ text?: string }>> {
    const route = await this.route();
    const ask = (r: Route, abortSignal?: AbortSignal) =>
      r.client.models.generateContentStream({
        ...params,
        model: r.model,
        config: { ...params.config, abortSignal },
      });
    if (route.via === 'gemini') return ask(route, signal);

    const ctl = linked(signal);
    const start = Date.now();
    let first: {
      it: AsyncIterator<{ text?: string }>;
      r: IteratorResult<{ text?: string }>;
    };
    try {
      first = await withTimeout(
        async () => {
          const it = (await ask(route, ctl.signal))[Symbol.asyncIterator]();
          const r = await it.next();
          if (r.done) throw new Error('empty answer');
          return { it, r };
        },
        route.o.firstTextMs,
        ctl,
      );
    } catch (err) {
      ctl.abort();
      if (signal?.aborted) throw err;
      const gemini = await this.fallback(err);
      if (!gemini) throw err;
      return ask(gemini, signal);
    }
    const firstMs = Date.now() - start;
    const logger = this.logger;
    const markDown = (why: string) => this.markDown(why);
    return (async function* () {
      try {
        yield first.r.value;
        for (let n = await first.it.next(); !n.done; n = await first.it.next())
          yield n.value;
        logger.log(
          `Ollama menjawab: teks pertama ${firstMs} ms, total ${Date.now() - start} ms`,
        );
      } catch (err) {
        if (!signal?.aborted)
          markDown(`gagal di tengah jawaban (${reason(err)})`);
        throw err;
      }
    })();
  }

  /**
   * JSON features and Main peran: one answer within `timeoutMs`. Ollama gets
   * its share of it (all of it without a Gemini key); Gemini what is left.
   * `geminiOnly`: long answers (materials, summaries) never go to Ollama.
   */
  async generate(
    params: AiParams,
    opts: { timeoutMs: number; geminiOnly?: boolean },
  ): Promise<string | undefined> {
    const start = Date.now();
    const route = opts.geminiOnly
      ? await this.geminiRoute()
      : await this.route();
    if (!route) throw unavailable();
    if (route.via === 'gemini') return this.call(route, params, opts.timeoutMs);

    const canFallBack = await this.hasGemini();
    const budget = canFallBack
      ? Math.round(opts.timeoutMs * route.o.timeShare)
      : opts.timeoutMs;
    try {
      const text = await this.call(route, params, budget);
      this.logger.log(`Ollama menjawab (JSON): total ${Date.now() - start} ms`);
      return text;
    } catch (err) {
      const gemini = canFallBack ? await this.fallback(err) : null;
      if (!gemini) throw err;
      return this.call(gemini, params, opts.timeoutMs - (Date.now() - start));
    }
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

  private async route(): Promise<Route> {
    const o = this.settings.ollama();
    if (!o) {
      const gemini = await this.geminiRoute();
      if (!gemini) throw unavailable();
      return gemini;
    }
    if (await this.healthy(o)) {
      this.switchTo('ollama');
      return this.ollamaRoute(o);
    }
    const gemini = await this.geminiRoute();
    // No Gemini key: Ollama anyway, as before this fallback existed.
    if (!gemini) return this.ollamaRoute(o);
    this.switchTo('gemini');
    return gemini;
  }

  // Ollama failed before answering: mark it down and hand over to Gemini.
  private async fallback(err: unknown): Promise<Route | null> {
    const gemini = await this.geminiRoute();
    this.markDown(reason(err));
    if (gemini) this.switchTo('gemini');
    return gemini;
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
    return { via: 'ollama', client: this.ollama.client, model: o.model, o };
  }

  // One line per switch, with the reason from the last health check.
  private switchTo(via: Route['via']) {
    if (this.lastVia === via) return;
    this.lastVia = via;
    const name = via === 'ollama' ? 'Ollama' : 'Gemini';
    this.logger.log(`Jalur AI → ${name}: ${this.health?.why ?? 'awal'}`);
  }

  private markDown(why: string) {
    this.health = { ok: false, at: Date.now(), why };
  }

  // Remembered 30 s when up, 15 s when down; checks at the same time share
  // one request. Only AI requests trigger a check: no background timer.
  private healthy(o: OllamaSettings): Promise<boolean> {
    const h = this.health;
    if (h && Date.now() - h.at < (h.ok ? HEALTHY_FOR_MS : UNHEALTHY_FOR_MS))
      return Promise.resolve(h.ok);
    return (this.checking ??= this.check(o).finally(() => {
      this.checking = null;
    }));
  }

  // Up = /api/ps answers 200 and lists our model as loaded.
  private async check(o: OllamaSettings): Promise<boolean> {
    const set = (ok: boolean, why: string) => {
      this.health = { ok, at: Date.now(), why };
      return ok;
    };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), PS_TIMEOUT_MS);
    try {
      const res = await fetch(`${o.url}/api/ps`, { signal: ctl.signal });
      if (!res.ok) return set(false, `/api/ps menjawab ${res.status}`);
      const body = (await res.json()) as { models?: { name?: string }[] };
      if (body.models?.some((m) => m.name === o.model))
        return set(true, 'model sudah dimuat');
      this.warm(o);
      return set(false, 'model belum dimuat');
    } catch (err) {
      return set(false, `Ollama tidak bisa dihubungi (${reason(err)})`);
    } finally {
      clearTimeout(timer);
    }
  }

  // Server up, model not loaded: load it in the background, one at a time.
  private warm(o: OllamaSettings) {
    if (this.warming) return;
    this.warming = true;
    this.logger.log(`Memuat model Ollama ${o.model} di latar belakang`);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), WARM_TIMEOUT_MS);
    void fetch(`${o.url}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: o.model }),
      signal: ctl.signal,
    })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        this.warming = false;
      });
  }
}
