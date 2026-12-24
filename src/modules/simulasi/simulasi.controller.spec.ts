import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import type { UploadedAudio } from '../stt/stt.service';
import type { NilaiSpeakingIbtDto } from './dto/nilai-ibt.dto';
import type { NilaiSpeakingDto } from './dto/nilai-ielts.dto';
import { NilaiIbtService } from './nilai-ibt.service';
import { NilaiIeltsService } from './nilai-ielts.service';
import { byteMaks, byteUntuk, TOTAL_BYTE_MAKS } from './rekaman';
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
  const ibt = { speaking: jest.fn(), writing: jest.fn() };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [SimulasiController],
      providers: [
        { provide: NilaiIeltsService, useValue: { speaking, writing } },
        { provide: NilaiIbtService, useValue: ibt },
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
    ibt.speaking.mockReset().mockResolvedValue({ soal: [] });
    ibt.writing.mockReset().mockResolvedValue({ nilai: 4 });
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

  describe('TOEFL iBT', () => {
    const ulang = { jenis: 'ulang', teks: 'The lab is open.', detik: 6 };
    const wawancara = { jenis: 'wawancara', teks: 'Why?', detik: 40.5 };
    const SOAL_IBT = JSON.stringify([
      ...Array<object>(7).fill(ulang),
      ...Array<object>(4).fill(wawancara),
    ]);
    const kirimIbt = () =>
      request(app.getHttpServer()).post('/simulasi/ibt/speaking');

    it('takes eleven questions and matches the recordings by name', async () => {
      await kirimIbt()
        .field('soal', SOAL_IBT)
        .attach('rekaman11', Buffer.from('sebelas'), 'k.webm')
        .attach('rekaman2', Buffer.from('dua'), 'b.webm')
        .expect(200, { soal: [] });
      const [, dto, files] = ibt.speaking.mock.calls[0] as [
        unknown,
        NilaiSpeakingIbtDto,
        Map<number, UploadedAudio>,
      ];
      expect(dto.soal).toHaveLength(11);
      expect(dto.soal[10]).toEqual(wawancara);
      expect(files.get(11)?.buffer.toString()).toBe('sebelas');
      expect(files.get(2)?.buffer.toString()).toBe('dua');
      expect(files.size).toBe(2);
      expect(speaking).not.toHaveBeenCalled();
    });

    it.each([
      ['not JSON', 'abc'],
      ['an unknown kind', JSON.stringify([{ ...ulang, jenis: 'part1' }])],
      ['without a text', JSON.stringify([{ ...ulang, teks: '' }])],
      ['with a negative length', JSON.stringify([{ ...ulang, detik: -1 }])],
      ['an empty list', '[]'],
      ['twelve in all', JSON.stringify(Array<object>(12).fill(ulang))],
    ])('refuses questions that are %s', async (_, soal) => {
      await kirimIbt().field('soal', soal).expect(400);
      expect(ibt.speaking).not.toHaveBeenCalled();
    });

    it('refuses too much audio, a far too big file, and a twelfth one', async () => {
      const res = await kirimIbt()
        .field('soal', SOAL_IBT)
        .attach('rekaman1', Buffer.alloc(TOTAL_BYTE_MAKS + 300_000), 'a.webm')
        .expect(413);
      expect(res.body).toMatchObject({ message: 'simulasi_audio_too_large' });
      const satu = await kirimIbt()
        .field('soal', SOAL_IBT)
        .attach('rekaman8', Buffer.alloc(byteUntuk(45) + 600_000), 'a.webm')
        .expect(413);
      expect(satu.body).toMatchObject({ message: 'File too large' });
      await kirimIbt()
        .field('soal', SOAL_IBT)
        .attach('rekaman12', Buffer.from('x'), 'a.webm')
        .expect(400);
      expect(ibt.speaking).not.toHaveBeenCalled();
    });

    it('takes the two Writing tasks, also without an answer', async () => {
      const tulis = (isi: object) =>
        request(app.getHttpServer()).post('/simulasi/ibt/writing').send(isi);
      const isi = { soal: 'x', jawaban: '' };
      await tulis({ ...isi, tugas: 'email' }).expect(200, { nilai: 4 });
      await tulis({ ...isi, tugas: 'discussion' }).expect(200);
      await tulis({ ...isi, tugas: 'task2' }).expect(400);
      await tulis({ tugas: 'email', soal: 'x' }).expect(400);
      await tulis({
        ...isi,
        tugas: 'email',
        jawaban: 'a'.repeat(10_001),
      }).expect(400);
      expect(ibt.writing).toHaveBeenCalledTimes(2);
      expect(writing).not.toHaveBeenCalled();
    });
  });
});
