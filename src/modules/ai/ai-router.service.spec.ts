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

// What @google/genai throws: an Error with the HTTP status.
const apiError = (status: number, message = `status ${status}`) =>
  Object.assign(new Error(message), { status });

async function* texts(...t: string[]) {
  await Promise.resolve();
  for (const text of t) yield { text };
}
async function* textThenFail(text: string) {
  await Promise.resolve();
  yield { text };
  throw new Error('connection reset');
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
  it('Gemini first, with the saved model; Ollama is not called', async () => {
    const router = setup();
    expect(await read(await router.stream(params))).toBe('from gemini');
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from gemini',
    );
    expect(modelOf(gemini.generateContentStream)).toBe('gemini-x');
    expect(ollama.generateContent).not.toHaveBeenCalled();
    expect(ollama.generateContentStream).not.toHaveBeenCalled();
  });

  it.each([429, 503])(
    'Gemini answers %i: Ollama answers instead',
    async (status) => {
      gemini.generateContentStream.mockRejectedValue(apiError(status));
      const router = setup();
      expect(await read(await router.stream(params))).toBe('from ollama');
      expect(modelOf(ollama.generateContentStream)).toBe('qwen3.5:9b');
    },
  );

  it('a failed Gemini is skipped for 60 s, then tried again; one log line per switch', async () => {
    gemini.generateContent.mockRejectedValueOnce(apiError(429));
    const router = setup();
    await router.generate(params, { timeoutMs: 45_000 });
    await router.generate(params, { timeoutMs: 45_000 });
    expect(gemini.generateContent).toHaveBeenCalledTimes(1);
    expect(ollama.generateContent).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(61_000);
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from gemini',
    );
    const switches = log.mock.calls
      .map(([m]) => String(m))
      .filter((m) => m.includes('→'));
    expect(switches).toEqual([
      expect.stringContaining('Ollama'),
      expect.stringContaining('Gemini'),
    ]);
  });

  it('a request Gemini refuses (400) is not sent to Ollama', async () => {
    gemini.generateContent.mockRejectedValue(apiError(400, 'blocked'));
    const router = setup();
    await expect(
      router.generate(params, { timeoutMs: 45_000 }),
    ).rejects.toThrow('blocked');
    expect(ollama.generateContent).not.toHaveBeenCalled();
  });

  it('a wrong Gemini key (also 400) does switch', async () => {
    gemini.generateContent.mockRejectedValue(
      apiError(400, 'API key not valid. Please pass a valid API key.'),
    );
    const router = setup();
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from ollama',
    );
  });

  it('both fail: the error comes back, and Gemini is asked first next time', async () => {
    gemini.generateContent.mockRejectedValue(apiError(503));
    ollama.generateContent.mockRejectedValue(new Error('ECONNREFUSED'));
    const router = setup();
    await expect(
      router.generate(params, { timeoutMs: 45_000 }),
    ).rejects.toThrow('ECONNREFUSED');
    gemini.generateContent.mockResolvedValue({ text: 'from gemini' });
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from gemini',
    );
  });

  it('without OLLAMA_URL: Gemini only, with no time limit of ours', async () => {
    gemini.generateContentStream.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40_000));
      return texts('slow gemini');
    });
    const router = setup({ ollama: null });
    const started = router.stream(params);
    await jest.advanceTimersByTimeAsync(40_000);
    expect(await read(await started)).toBe('slow gemini');
  });

  it('without a Gemini key: Ollama only', async () => {
    const router = setup({ key: false });
    expect(await read(await router.stream(params))).toBe('from ollama');
    expect(gemini.generateContentStream).not.toHaveBeenCalled();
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
  it('Gemini fails after text: not repeated, and skipped next time', async () => {
    gemini.generateContentStream.mockImplementation(() =>
      Promise.resolve(textThenFail('half ')),
    );
    const router = setup();
    await expect(read(await router.stream(params))).rejects.toThrow(
      'connection reset',
    );
    expect(ollama.generateContentStream).not.toHaveBeenCalled();
    expect(await read(await router.stream(params))).toBe('from ollama');
  });

  it('first text later than OLLAMA_FIRST_TEXT_MS: Gemini is cancelled, Ollama answers', async () => {
    gemini.generateContentStream.mockImplementation(never);
    const router = setup();
    const started = router.stream(params);
    await jest.advanceTimersByTimeAsync(25_000);
    expect(await read(await started)).toBe('from ollama');
    expect(signalOf(gemini.generateContentStream).aborted).toBe(true);
  });

  it('the learner leaving is not a reason to switch', async () => {
    const leave = new AbortController();
    // Gemini stops when the signal the router passed on is aborted.
    gemini.generateContentStream.mockImplementation(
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
    expect(ollama.generateContentStream).not.toHaveBeenCalled();
  });
});

describe('AiRouterService.generate (JSON, Main peran)', () => {
  it.each([20_000, 45_000])(
    'Gemini over its share of %i ms: Ollama answers within the caller limit',
    async (timeoutMs) => {
      gemini.generateContent.mockImplementation(never);
      ollama.generateContent.mockImplementation(
        (p: { config: { abortSignal: AbortSignal } }) =>
          new Promise((resolve, reject) => {
            p.config.abortSignal.addEventListener('abort', () =>
              reject(new Error('ollama aborted')),
            );
            setTimeout(() => resolve({ text: 'late ollama' }), timeoutMs);
          }),
      );
      const router = setup();
      const answer = router.generate(params, { timeoutMs });
      answer.catch(() => undefined);
      await jest.advanceTimersByTimeAsync(timeoutMs / 2);
      expect(signalOf(gemini.generateContent).aborted).toBe(true);
      expect(ollama.generateContent).toHaveBeenCalledTimes(1);
      // Ollama gets only what is left: the caller's limit still holds.
      await jest.advanceTimersByTimeAsync(timeoutMs / 2);
      await expect(answer).rejects.toThrow();
    },
  );

  it('with the default share (0.25), Gemini gets 75% of a Main peran turn', async () => {
    gemini.generateContent.mockImplementation(never);
    const router = setup({ ollama: { ...OLLAMA, timeShare: 0.25 } });
    const answer = router.generate(params, { timeoutMs: 20_000 });
    await jest.advanceTimersByTimeAsync(14_999);
    expect(ollama.generateContent).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(await answer).toBe('from ollama');
  });

  it('geminiOnly: never Ollama, even while Gemini is marked down', async () => {
    gemini.generateContent.mockRejectedValueOnce(apiError(503));
    const router = setup();
    await router.generate(params, { timeoutMs: 30_000 }); // marks Gemini down
    expect(
      await router.generate(params, { timeoutMs: 90_000, geminiOnly: true }),
    ).toBe('from gemini');
    expect(ollama.generateContent).toHaveBeenCalledTimes(1);
  });

  it('geminiOnly without a Gemini key: 503 ai_unavailable', async () => {
    const router = setup({ key: false });
    await expect(
      router.generate(params, { timeoutMs: 90_000, geminiOnly: true }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(await router.hasGemini()).toBe(false);
  });
});
