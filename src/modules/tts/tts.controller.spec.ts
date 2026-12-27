import 'reflect-metadata';
import { TtsController } from './tts.controller';

jest.mock('../../common/decorators/access-auth.decorator', () => ({
  AccessAuth: () => () => undefined,
}));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));

const headers = async (version: string, v?: string) => {
  const set: Record<string, string> = {};
  const res = {
    set: (k: string, value: string) => (set[k] = value),
    type: () => ({ sendFile: () => undefined }),
  };
  const tts = {
    version,
    assertRate: () => undefined,
    audio: () => Promise.resolve('/a.mp3'),
  };
  await new TtsController(tts as never).speak(
    { tokenId: 't' } as never,
    { text: 'Hi.', voice: 'af_heart', speed: 0.95, v },
    res as never,
  );
  return set;
};

const FOREVER = 'private, max-age=31536000, immutable';

describe('TtsController', () => {
  it.each([
    ['supertonic3-r1', 'supertonic3-r1', FOREVER],
    ['supertonic3-r1', 'kokoro', 'no-store'],
    ['supertonic3-r1', undefined, 'no-store'],
    ['kokoro', 'kokoro', FOREVER],
    ['kokoro', 'supertonic3-r1', 'no-store'],
    // The app from before versions: works as it did.
    ['kokoro', undefined, FOREVER],
  ])('speaking %s, asked for %s: %s', async (version, v, cache) => {
    expect(await headers(version, v)).toEqual({
      'X-TTS-Version': version,
      'Cache-Control': cache,
    });
  });
});
