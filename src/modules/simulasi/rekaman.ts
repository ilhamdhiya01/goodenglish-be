import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { finished } from 'node:stream/promises';
import type { UploadedAudio } from '../stt/stt.service';

// Limits for the recordings of one Speaking test. They are only passed
// through to Gemini: never stored, never logged.

interface Batas<J extends string | number> {
  /** Longest answer per kind of question, in seconds. */
  detik: Record<J, number>;
  /** How many questions of that kind a test can have. */
  soal: Record<J, number>;
}

// IELTS
export type PartSpeaking = 1 | 2 | 3;

/** Longest answer per part, in seconds, and how many questions it can have. */
export const DETIK_MAKS: Record<PartSpeaking, number> = {
  1: 30,
  2: 120,
  3: 60,
};
export const SOAL_MAKS: Record<PartSpeaking, number> = { 1: 9, 2: 1, 3: 5 };
export const REKAMAN_MAKS = 15;

// TOEFL iBT: Listen and Repeat, then the interview.
export const JENIS_IBT = ['ulang', 'wawancara'] as const;
export type JenisIbt = (typeof JENIS_IBT)[number];
export const BATAS_IBT: Batas<JenisIbt> = {
  detik: { ulang: 12, wawancara: 45 },
  soal: { ulang: 7, wawancara: 4 },
};
export const REKAMAN_MAKS_IBT = 11;

/** Recorders stop a little late. */
export const TOLERANSI_DETIK = 2;

// Browsers record at 32–160 kbit/s (Safari the most). 256 kbit/s leaves room
// and still ties a file's size to how long the answer may be.
const BYTE_PER_DETIK = 32_000;
export const byteUntuk = (detik: number) => detik * BYTE_PER_DETIK + 100_000;
export const byteMaks = (part: PartSpeaking) => byteUntuk(DETIK_MAKS[part]);

/** All recordings together. In base64 this is 16 MB, below the 20 MB Gemini
 * takes in one request. */
export const TOTAL_BYTE_MAKS = 12_000_000;
// Plus the questions and the multipart framing.
const BADAN_BYTE_MAKS = TOTAL_BYTE_MAKS + 200_000;

export const galatRekaman = (status: number, message: string) =>
  new HttpException({ field: 'rekaman', message }, status);

/** What the file really is, by its first bytes: the browser's own label can be
 * missing or wrong. null = not a recording we accept. */
export const jenisAudio = (b: Buffer): string | null => {
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return 'audio/webm';
  if (b.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/m4a';
  return null;
};

export interface Rekaman {
  data: string;
  mimeType: string;
}

/** One entry per question; null = no recording, or an empty one. `files`: by
 * question number, from 1. */
export const periksaRekaman = <J extends string | number>(
  soal: { jenis: J; detik: number }[],
  batas: Batas<J>,
  files: Map<number, UploadedAudio>,
): (Rekaman | null)[] => {
  const jumlah = (jenis: J) => soal.filter((s) => s.jenis === jenis).length;
  if (soal.some(({ jenis }) => jumlah(jenis) > batas.soal[jenis]))
    throw new UnprocessableEntityException({
      field: 'soal',
      message: 'simulasi_too_many_questions',
    });
  if ([...files.keys()].some((n) => n > soal.length))
    throw galatRekaman(422, 'simulasi_audio_unknown_question');

  let total = 0;
  return soal.map(({ jenis, detik }, i) => {
    const file = files.get(i + 1);
    if (!file?.size) return null;
    const detikMaks = batas.detik[jenis];
    total += file.size;
    if (file.size > byteUntuk(detikMaks) || total > TOTAL_BYTE_MAKS)
      throw galatRekaman(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'simulasi_audio_too_large',
      );
    if (detik > detikMaks + TOLERANSI_DETIK)
      throw galatRekaman(422, 'simulasi_audio_too_long');
    const mimeType = jenisAudio(file.buffer);
    if (!mimeType) throw galatRekaman(422, 'simulasi_bad_audio');
    return { data: file.buffer.toString('base64'), mimeType };
  });
};

/** Turns an oversized upload away before multer puts it in memory: multer has
 * a limit per file, not for all files together. */
@Injectable()
export class BatasUnggahGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const panjang = req.headers['content-length'];
    if (!panjang)
      throw galatRekaman(
        HttpStatus.LENGTH_REQUIRED,
        'simulasi_length_required',
      );
    if (Number(panjang) > BADAN_BYTE_MAKS) {
      // Read and drop the body first: answering while the client is still
      // sending can reset the connection, and then the code never arrives.
      req.resume();
      await finished(req).catch(() => undefined);
      throw galatRekaman(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'simulasi_audio_too_large',
      );
    }
    return true;
  }
}
