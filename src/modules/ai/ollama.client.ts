import type {
  Content,
  GenerateContentParameters,
  GoogleGenAI,
} from '@google/genai';

// Local development only (OLLAMA_URL set): the Gemini calls the app makes,
// answered by an Ollama model through /api/chat. Text parts only, which is
// all the app sends.

interface OllamaChunk {
  message?: { content?: string };
  error?: string;
}

const text = (c: Content) => (c.parts ?? []).map((p) => p.text ?? '').join('');

const body = (
  p: GenerateContentParameters,
  stream: boolean,
  think: boolean,
) => {
  const config = p.config ?? {};
  const system =
    typeof config.systemInstruction === 'string'
      ? config.systemInstruction
      : '';
  const contents = (Array.isArray(p.contents) ? p.contents : []) as Content[];
  // Thinking only for free text (Tanya AI): with a JSON schema the model
  // thinks past every timeout the app sets.
  const thinking = think && !config.responseJsonSchema;
  return JSON.stringify({
    model: p.model,
    stream,
    // OLLAMA_THINK: better chat answers, several times slower.
    think: thinking,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      ...contents.map((c) => ({
        role: c.role === 'model' ? 'assistant' : 'user',
        content: text(c),
      })),
    ],
    // Gemini's responseJsonSchema → Ollama's structured output.
    ...(config.responseJsonSchema ? { format: config.responseJsonSchema } : {}),
    options: {
      ...(config.temperature !== undefined
        ? { temperature: config.temperature }
        : {}),
      // Ollama counts thinking toward num_predict: with thinking on, the
      // answer would be cut off, so only the callers' timeouts limit it.
      ...(config.maxOutputTokens && !thinking
        ? { num_predict: config.maxOutputTokens }
        : {}),
    },
  });
};

const post = async (
  url: string,
  p: GenerateContentParameters,
  stream: boolean,
  think: boolean,
) => {
  const res = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body(p, stream, think),
    signal: p.config?.abortSignal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  }
  return res;
};

// Ollama streams one JSON object per line.
async function* lines(res: Response): AsyncGenerator<OllamaChunk> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(bytes, { stream: true });
    const parts = rest.split('\n');
    rest = parts.pop() ?? '';
    for (const line of parts) if (line.trim()) yield JSON.parse(line);
  }
  if (rest.trim()) yield JSON.parse(rest);
}

/** Looks like the GoogleGenAI client to its callers.
 * shortcut: only models.generateContent(Stream) exist; add more if a caller
 * starts using other methods. */
export const createOllama = (url: string, think = false): GoogleGenAI =>
  ({
    models: {
      generateContent: async (p: GenerateContentParameters) => {
        const res = await post(url, p, false, think);
        const data = (await res.json()) as OllamaChunk;
        if (data.error) throw new Error(`Ollama: ${data.error}`);
        return { text: data.message?.content ?? '' };
      },
      generateContentStream: async (p: GenerateContentParameters) => {
        const res = await post(url, p, true, think);
        return (async function* () {
          for await (const chunk of lines(res)) {
            if (chunk.error) throw new Error(`Ollama: ${chunk.error}`);
            const t = chunk.message?.content;
            if (t) yield { text: t };
          }
        })();
      },
    },
  }) as unknown as GoogleGenAI;
