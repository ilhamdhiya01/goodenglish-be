import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { AiSettingsService, OllamaSettings } from './ai-settings.service';
import { AiRouterService } from './ai-router.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('./ai-settings.service', () => ({ AiSettingsService: class {} }));

// Gemini and Ollama clients: what each was asked, and what it answers.
const gemini = { generateContent: jest.fn(), generateContentStream: jest.fn() };
const ollama = { generateContent: jest.fn(), generateContentStream: jest.fn() };
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({ models: gemini })),
}));
jest.mock('./ollama.client', () => ({
  createOllama: jest.fn(() => ({ models: ollama })),
}));

const OLLAMA: OllamaSettings = {
  url: 'http://mac:11434',
  model: 'qwen3.5:9b',
  think: false,
  firstTextMs: 25_000,
  timeShare: 0.5,
};

// /api/ps answers: the model loaded, the server up without it, or down.
type Ps = 'loaded' | 'empty' | 'down';
const fetchMock = jest.fn();
const psWith = (state: Ps) =>
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith('/api/generate')) return new Promise(() => undefined);
    if (state === 'down') return Promise.reject(new Error('ECONNREFUSED'));
    const models = state === 'loaded' ? [{ name: OLLAMA.model }] : [];
    return Promise.resolve(
      new Response(JSON.stringify({ models }), { status: 200 }),
    );
  });
const psCalls = () =>
  fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/api/ps')).length;
const warmCalls = (): [string, RequestInit][] =>
  (fetchMock.mock.calls as [string, RequestInit][]).filter(([u]) =>
    u.endsWith('/api/generate'),
  );

const setup = (
  opts: { ollama?: OllamaSettings | null; key?: boolean } = {},
) => {
  const settings = {
    ollama: jest.fn(() => (opts.ollama === undefined ? OLLAMA : opts.ollama)),
    active: jest
      .fn()
      .mockResolvedValue(
        opts.key === false ? null : { apiKey: 'key', model: 'gemini-x' },
      ),
  };
  return new AiRouterService(settings as unknown as AiSettingsService);
};

const params = { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] };
const modelOf = (fn: jest.Mock, i = 0) =>
  (fn.mock.calls[i][0] as { model: string }).model;
const signalOf = (fn: jest.Mock, i = 0) =>
  (fn.mock.calls[i][0] as { config: { abortSignal: AbortSignal } }).config
    .abortSignal;

async function* texts(...t: string[]) {
  await Promise.resolve();
  for (const text of t) yield { text };
}
async function* textThenFail(text: string) {
  await Promise.resolve();
  yield { text };
  throw new Error('Ollama: connection reset');
}
const read = async (s: AsyncIterable<{ text?: string }>) => {
  let out = '';
  for await (const c of s) out += c.text ?? '';
  return out;
};
const never = () => new Promise<never>(() => undefined);

let log: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.clearAllMocks();
  global.fetch = fetchMock;
  log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
  jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  gemini.generateContent.mockResolvedValue({ text: 'from gemini' });
  gemini.generateContentStream.mockImplementation(() =>
    Promise.resolve(texts('from ', 'gemini')),
  );
  ollama.generateContent.mockResolvedValue({ text: 'from ollama' });
  ollama.generateContentStream.mockImplementation(() =>
    Promise.resolve(texts('from ', 'ollama')),
  );
});
afterEach(() => jest.useRealTimers());

describe('AiRouterService: which model answers', () => {
  it('uses Ollama when its model is loaded; Gemini is not called', async () => {
    psWith('loaded');
    const router = setup();
    expect(await read(await router.stream(params))).toBe('from ollama');
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from ollama',
    );
    expect(modelOf(ollama.generateContentStream)).toBe('qwen3.5:9b');
    expect(gemini.generateContent).not.toHaveBeenCalled();
    expect(gemini.generateContentStream).not.toHaveBeenCalled();
  });

  it('falls back to the saved Gemini key and model when /api/ps fails', async () => {
    psWith('down');
    const router = setup();
    expect(await read(await router.stream(params))).toBe('from gemini');
    expect(modelOf(gemini.generateContentStream)).toBe('gemini-x');
    expect(ollama.generateContentStream).not.toHaveBeenCalled();
  });

  it('treats a /api/ps that never answers as down (2 s)', async () => {
    fetchMock.mockImplementation(
      (_u: string, init?: { signal?: AbortSignal }) =>
        new Promise((_, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          ),
        ),
    );
    const router = setup();
    const answer = router.generate(params, { timeoutMs: 45_000 });
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await answer).toBe('from gemini');
  });

  it('server up without the model: Gemini answers, the model is loaded once', async () => {
    psWith('empty');
    const router = setup();
    const answers = await Promise.all(
      [1, 2, 3].map(() => router.generate(params, { timeoutMs: 45_000 })),
    );
    expect(answers).toEqual(['from gemini', 'from gemini', 'from gemini']);
    expect(psCalls()).toBe(1); // concurrent checks share one request
    expect(warmCalls()).toHaveLength(1);
    expect(JSON.parse(warmCalls()[0][1].body as string)).toEqual({
      model: 'qwen3.5:9b',
    });
  });

  it('remembers a check: healthy 30 s, unhealthy 15 s', async () => {
    psWith('loaded');
    const router = setup();
    await router.generate(params, { timeoutMs: 45_000 });
    await jest.advanceTimersByTimeAsync(29_000);
    await router.generate(params, { timeoutMs: 45_000 });
    expect(psCalls()).toBe(1);
    await jest.advanceTimersByTimeAsync(2_000);
    await router.generate(params, { timeoutMs: 45_000 });
    expect(psCalls()).toBe(2);

    psWith('down');
    const down = setup();
    await down.generate(params, { timeoutMs: 45_000 });
    await jest.advanceTimersByTimeAsync(14_000);
    await down.generate(params, { timeoutMs: 45_000 });
    expect(psCalls()).toBe(3);
    await jest.advanceTimersByTimeAsync(2_000);
    await down.generate(params, { timeoutMs: 45_000 });
    expect(psCalls()).toBe(4);
  });

  it('goes back to Ollama once it is loaded again, logging each switch once', async () => {
    psWith('down');
    const router = setup();
    await router.generate(params, { timeoutMs: 45_000 });
    await router.generate(params, { timeoutMs: 45_000 });
    psWith('loaded');
    await jest.advanceTimersByTimeAsync(16_000);
    await router.generate(params, { timeoutMs: 45_000 });
    await router.generate(params, { timeoutMs: 45_000 });
    expect(ollama.generateContent).toHaveBeenCalledTimes(2);
    const switches = log.mock.calls
      .map(([m]) => String(m))
      .filter((m) => m.includes('→'));
    expect(switches).toEqual([
      expect.stringContaining('Gemini'),
      expect.stringContaining('Ollama'),
    ]);
  });

  it('without OLLAMA_URL: Gemini as before, no /api/ps call', async () => {
    const router = setup({ ollama: null });
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from gemini',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('unhealthy and no Gemini key: still asks Ollama, as before', async () => {
    psWith('down');
    ollama.generateContent.mockRejectedValue(new Error('ECONNREFUSED'));
    const router = setup({ key: false });
    await expect(
      router.generate(params, { timeoutMs: 45_000 }),
    ).rejects.toThrow('ECONNREFUSED');
    expect(ollama.generateContent).toHaveBeenCalledTimes(1);
  });

  it('assertAvailable: 503 only with neither Ollama nor a Gemini key', async () => {
    await expect(
      setup({ ollama: null, key: false }).assertAvailable(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(setup({ key: false }).assertAvailable()).resolves.toBe(
      undefined,
    );
    await expect(setup({ ollama: null }).assertAvailable()).resolves.toBe(
      undefined,
    );
  });
});

describe('AiRouterService.stream (Tanya AI)', () => {
  it('Ollama fails before any text: asked again once, on Gemini', async () => {
    psWith('loaded');
    ollama.generateContentStream.mockRejectedValue(new Error('Ollama 500'));
    const router = setup();
    expect(await read(await router.stream(params))).toBe('from gemini');
    expect(gemini.generateContentStream).toHaveBeenCalledTimes(1);
  });

  it('Ollama fails after text: not repeated, and marked unhealthy', async () => {
    psWith('loaded');
    ollama.generateContentStream.mockImplementation(() =>
      Promise.resolve(textThenFail('half ')),
    );
    const router = setup();
    await expect(read(await router.stream(params))).rejects.toThrow(
      'connection reset',
    );
    expect(gemini.generateContentStream).not.toHaveBeenCalled();
    // The next question skips Ollama without asking /api/ps again.
    expect(await read(await router.stream(params))).toBe('from gemini');
    expect(psCalls()).toBe(1);
  });

  it('first text later than OLLAMA_FIRST_TEXT_MS: Ollama is cancelled, Gemini answers', async () => {
    psWith('loaded');
    ollama.generateContentStream.mockImplementation(never);
    const router = setup();
    const started = router.stream(params);
    await jest.advanceTimersByTimeAsync(25_000);
    expect(await read(await started)).toBe('from gemini');
    expect(signalOf(ollama.generateContentStream).aborted).toBe(true);
  });

  it('the learner leaving is not a reason to switch', async () => {
    psWith('loaded');
    const leave = new AbortController();
    // Ollama stops when the signal the router passed on is aborted.
    ollama.generateContentStream.mockImplementation(
      (p: { config: { abortSignal: AbortSignal } }) =>
        new Promise((_, reject) => {
          const s = p.config.abortSignal;
          if (s.aborted) reject(new Error('aborted'));
          s.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const router = setup();
    const started = router.stream(params, leave.signal);
    started.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(0);
    leave.abort();
    await expect(started).rejects.toThrow('aborted');
    expect(gemini.generateContentStream).not.toHaveBeenCalled();
  });
});

describe('AiRouterService.generate (JSON, Main peran)', () => {
  it.each([20_000, 45_000])(
    'Ollama over its share of %i ms: Gemini answers within the caller limit',
    async (timeoutMs) => {
      psWith('loaded');
      ollama.generateContent.mockImplementation(never);
      gemini.generateContent.mockImplementation(
        (p: { config: { abortSignal: AbortSignal } }) =>
          new Promise((resolve, reject) => {
            p.config.abortSignal.addEventListener('abort', () =>
              reject(new Error('gemini aborted')),
            );
            setTimeout(() => resolve({ text: 'late gemini' }), timeoutMs);
          }),
      );
      const router = setup();
      const answer = router.generate(params, { timeoutMs });
      answer.catch(() => undefined);
      await jest.advanceTimersByTimeAsync(timeoutMs / 2);
      expect(signalOf(ollama.generateContent).aborted).toBe(true);
      expect(gemini.generateContent).toHaveBeenCalledTimes(1);
      // Gemini gets only what is left: the caller's limit still holds.
      await jest.advanceTimersByTimeAsync(timeoutMs / 2);
      await expect(answer).rejects.toThrow();
    },
  );

  it('Ollama error before an answer: asked again on Gemini', async () => {
    psWith('loaded');
    ollama.generateContent.mockRejectedValue(
      new Error('Ollama: model crashed'),
    );
    const router = setup();
    expect(await router.generate(params, { timeoutMs: 30_000 })).toBe(
      'from gemini',
    );
  });

  it('geminiOnly: Gemini even when Ollama is healthy, without asking /api/ps', async () => {
    psWith('loaded');
    const router = setup();
    expect(
      await router.generate(params, { timeoutMs: 90_000, geminiOnly: true }),
    ).toBe('from gemini');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ollama.generateContent).not.toHaveBeenCalled();
  });

  it('geminiOnly without a Gemini key: 503 ai_unavailable', async () => {
    const router = setup({ key: false });
    await expect(
      router.generate(params, { timeoutMs: 90_000, geminiOnly: true }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(await router.hasGemini()).toBe(false);
  });
});
