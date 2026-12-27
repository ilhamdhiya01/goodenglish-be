import configuration from './configuration';

describe('configuration: tts', () => {
  const env = process.env;
  afterEach(() => (process.env = env));

  const tts = (engine?: string) => {
    process.env = {
      ...env,
      TTS_ENGINE: engine,
      TTS_URL: 'http://tts:8000/',
      TTS_SUPERTONIC_URL: 'http://tts-supertonic:8000/',
    };
    return configuration().tts;
  };

  it('speaks with Kokoro unless told otherwise', () => {
    expect(tts()).toMatchObject({ url: 'http://tts:8000', version: 'kokoro' });
  });

  it('switches address and version together', () => {
    expect(tts('supertonic')).toMatchObject({
      url: 'http://tts-supertonic:8000',
      version: 'supertonic3-r1',
    });
  });
});
