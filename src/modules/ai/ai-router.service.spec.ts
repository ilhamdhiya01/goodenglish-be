import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { AiSettingsService, OllamaSettings } from './ai-settings.service';
import { AiRouterService } from './ai-router.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('./ai-settings.service', () => ({ AiSettingsService: class {} }));

// Gemini and Ollama clients: what each was asked, and what it answers. The
// model from Admin ("gemini-x") and the spare share the Gemini client.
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
  opts: {
    ollama?: OllamaSettings | null;
    key?: boolean;
    model?: string;
  } = {},
) => {
  const settings = {
    ollama: jest.fn(() => (opts.ollama === undefined ? OLLAMA : opts.ollama)),
    active: jest
      .fn()
      .mockResolvedValue(
        opts.key === false
          ? null
          : { apiKey: 'key', model: opts.model ?? 'gemini-x' },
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
/** Only the model from Admin does this; the spare answers. */
const onlyMain =
  (does: () => Promise<unknown>) =>
  ({ model }: { model: string }) =>
    model === 'gemini-x' ? does() : Promise.resolve({ text: 'from spare' });
const onlyMainStream =
  (does: () => Promise<unknown>) =>
  ({ model }: { model: string }) =>
    model === 'gemini-x' ? does() : Promise.resolve(texts('from ', 'spare'));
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
    'the model from Admin answers %i: the spare Gemini model answers, not Ollama',
    async (status) => {
      const fails = () => Promise.reject(apiError(status));
      gemini.generateContentStream.mockImplementation(onlyMainStream(fails));
      gemini.generateContent.mockImplementation(onlyMain(fails));
      expect(await read(await setup().stream(params))).toBe('from spare');
      expect(await setup().generate(params, { timeoutMs: 45_000 })).toBe(
        'from spare',
      );
      expect(modelOf(gemini.generateContentStream, 1)).toBe(
        'gemini-3.5-flash-lite',
      );
      expect(ollama.generateContentStream).not.toHaveBeenCalled();
      expect(ollama.generateContent).not.toHaveBeenCalled();
    },
  );

  it('the spare is never the model from Admin itself', async () => {
    gemini.generateContentStream.mockRejectedValue(apiError(429));
    const router = setup({ model: 'gemini-3.5-flash-lite' });
    await read(await router.stream(params));
    expect(modelOf(gemini.generateContentStream, 0)).toBe(
      'gemini-3.5-flash-lite',
    );
    expect(modelOf(gemini.generateContentStream, 1)).toBe(
      'gemini-3.1-flash-lite',
    );
  });

  it.each([429, 503])(
    'both Gemini models answer %i: Ollama answers instead',
    async (status) => {
      gemini.generateContentStream.mockRejectedValue(apiError(status));
      const router = setup();
      expect(await read(await router.stream(params))).toBe('from ollama');
      expect(modelOf(ollama.generateContentStream)).toBe('qwen3.5:9b');
    },
  );

  it('without OLLAMA_URL the spare still answers', async () => {
    const fails = () => Promise.reject(apiError(429));
    gemini.generateContentStream.mockImplementation(onlyMainStream(fails));
    gemini.generateContent.mockImplementation(onlyMain(fails));
    const none = { ollama: null };
    expect(await read(await setup(none).stream(params))).toBe('from spare');
    expect(await setup(none).generate(params, { timeoutMs: 45_000 })).toBe(
      'from spare',
    );
  });

  it('a failed Gemini is skipped for 60 s, then tried again; one log line per switch', async () => {
    gemini.generateContent.mockRejectedValueOnce(apiError(429));
    const router = setup();
    await router.generate(params, { timeoutMs: 45_000 });
    await router.generate(params, { timeoutMs: 45_000 });
    expect([0, 1, 2].map((i) => modelOf(gemini.generateContent, i))).toEqual([
      'gemini-x',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);

    await jest.advanceTimersByTimeAsync(61_000);
    expect(await router.generate(params, { timeoutMs: 45_000 })).toBe(
      'from gemini',
    );
    const switches = log.mock.calls
      .map(([m]) => String(m))
      .filter((m) => m.includes('→'));
    expect(switches).toEqual([
      'Jalur AI → Gemini cadangan',
      'Jalur AI → Gemini',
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

  it('all fail: the error comes back, and Gemini is asked first next time', async () => {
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
    gemini.generateContentStream.mockImplementation(
      onlyMainStream(() => Promise.resolve(textThenFail('half '))),
    );
    const router = setup();
    await expect(read(await router.stream(params))).rejects.toThrow(
      'connection reset',
    );
    expect(gemini.generateContentStream).toHaveBeenCalledTimes(1);
    expect(ollama.generateContentStream).not.toHaveBeenCalled();
    expect(await read(await router.stream(params))).toBe('from spare');
  });

  it('first text later than OLLAMA_FIRST_TEXT_MS: Gemini is cancelled, Ollama answers', async () => {
    gemini.generateContentStream.mockImplementation(never);
    const router = setup();
    const started = router.stream(params);
    await jest.advanceTimersByTimeAsync(25_000);
    expect(await read(await started)).toBe('from ollama');
    expect(signalOf(gemini.generateContentStream).aborted).toBe(true);
    // Not the spare: the learner would wait as long again on Google.
    expect(gemini.generateContentStream).toHaveBeenCalledTimes(1);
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

  it('the spare failing too leaves Ollama its share of the time', async () => {
    gemini.generateContent.mockImplementation(({ model }) =>
      model === 'gemini-x' ? Promise.reject(apiError(429)) : never(),
    );
    const router = setup({ ollama: { ...OLLAMA, timeShare: 0.25 } });
    const answer = router.generate(params, { timeoutMs: 20_000 });
    await jest.advanceTimersByTimeAsync(14_999);
    expect(ollama.generateContent).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(await answer).toBe('from ollama');
  });

  it('geminiOnly: the spare may answer, never Ollama', async () => {
    const long = { timeoutMs: 90_000, geminiOnly: true };
    const router = setup();
    gemini.generateContent.mockImplementation(
      onlyMain(() => Promise.reject(apiError(429))),
    );
    expect(await router.generate(params, long)).toBe('from spare');
    gemini.generateContent.mockRejectedValue(apiError(429));
    await expect(router.generate(params, long)).rejects.toThrow('status 429');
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
