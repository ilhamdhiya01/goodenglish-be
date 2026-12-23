import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import type { UploadedAudio } from '../stt/stt.service';
import type { NilaiSpeakingDto } from './dto/nilai-ielts.dto';
import { NilaiIeltsService } from './nilai-ielts.service';
import { byteMaks, TOTAL_BYTE_MAKS } from './rekaman';
import { SimulasiController } from './simulasi.controller';

jest.mock('@google/genai', () => ({ ThinkingLevel: {} }));
// Jest can't load @nestjs/config and @nestjs/passport (ESM only). Sessions are
// not tested here.
jest.mock('../ai/gemini-json.service', () => ({ GeminiJsonService: class {} }));
jest.mock('../ai/ai-quota.service', () => ({ AiQuotaService: class {} }));
jest.mock('../../common/decorators/access-auth.decorator', () => ({
  AccessAuth: () => () => undefined,
}));

const SOAL = JSON.stringify([
  { part: 1, pertanyaan: 'Where do you live?', detik: 12.5 },
  { part: 1, pertanyaan: 'Do you work?', detik: 0 },
  { part: 2, pertanyaan: 'Describe a place.', detik: 90 },
]);

describe('SimulasiController', () => {
  let app: INestApplication<Server>;
  const speaking = jest.fn();
  const writing = jest.fn();

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [SimulasiController],
      providers: [
        { provide: NilaiIeltsService, useValue: { speaking, writing } },
      ],
    }).compile();
    app = mod.createNestApplication();
    // Same options as CommonModule.
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    speaking.mockReset().mockResolvedValue({ band: 6 });
    writing.mockReset().mockResolvedValue({ band: 6 });
  });

  const kirim = () =>
    request(app.getHttpServer()).post('/simulasi/ielts/speaking');

  it('matches each recording to its question by field name', async () => {
    await kirim()
      .field('soal', SOAL)
      .attach('rekaman3', Buffer.from('tiga'), 'c.webm')
      .attach('rekaman1', Buffer.from('satu'), 'a.webm')
      .expect(200, { band: 6 });
    const [, dto, files] = speaking.mock.calls[0] as [
      unknown,
      NilaiSpeakingDto,
      Map<number, UploadedAudio>,
    ];
    expect(dto.soal[2]).toEqual({
      part: 2,
      pertanyaan: 'Describe a place.',
      detik: 90,
    });
    expect(files.get(1)?.buffer.toString()).toBe('satu');
    expect(files.get(3)?.buffer.toString()).toBe('tiga');
    expect(files.has(2)).toBe(false);
  });

  it('accepts a test without any recording', async () => {
    await kirim().field('soal', SOAL).expect(200);
    expect(
      (
        speaking.mock.calls[0] as [unknown, unknown, Map<number, UploadedAudio>]
      )[2].size,
    ).toBe(0);
  });

  it.each([
    ['not JSON', 'abc'],
    ['not a list', '{"part":1}'],
    ['a list of numbers', '[1]'],
    ['a list of null', '[null]'],
    ['an unknown part', '[{"part":4,"pertanyaan":"x","detik":1}]'],
    ['an empty list', '[]'],
  ])('refuses questions that are %s', async (_, soal) => {
    await kirim().field('soal', soal).expect(400);
    expect(speaking).not.toHaveBeenCalled();
  });

  it('turns an upload over the total away before multer reads it', async () => {
    const res = await kirim()
      .field('soal', SOAL)
      .attach('rekaman1', Buffer.alloc(TOTAL_BYTE_MAKS + 300_000), 'a.webm')
      .expect(413);
    // Our own code, not multer's "File too large".
    expect(res.body).toMatchObject({ message: 'simulasi_audio_too_large' });
    expect(speaking).not.toHaveBeenCalled();
  });

  it('stops one file far over the limit in multer', async () => {
    await kirim()
      .field('soal', SOAL)
      .attach('rekaman1', Buffer.alloc(byteMaks(2) + 600_000), 'a.webm')
      .expect(413);
  });

  it('refuses a recording under an unknown name', async () => {
    await kirim()
      .field('soal', SOAL)
      .attach('rekaman16', Buffer.from('x'), 'a.webm')
      .expect(400);
  });

  it('needs the chart data for Academic Task 1 only', async () => {
    const kirimTulis = (isi: object) =>
      request(app.getHttpServer()).post('/simulasi/ielts/writing').send(isi);
    const isi = { soal: 'x', jawaban: '' };
    await kirimTulis({ ...isi, tugas: 'task1-academic' }).expect(400);
    await kirimTulis({ ...isi, tugas: 'task1-academic', data: 'y' }).expect(
      200,
    );
    await kirimTulis({ ...isi, tugas: 'task1-umum' }).expect(200);
    await kirimTulis({ ...isi, tugas: 'task2' }).expect(200);
  });
});
