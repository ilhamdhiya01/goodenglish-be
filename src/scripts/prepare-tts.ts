// Makes this week's Bacaan and Menyimak audio ahead of a change of voice, so
// learners don't wait for it on the first day. Can be stopped (Ctrl+C) and
// run again: what is made already is skipped.
//
//   local:  pnpm tts:prepare
//   VPS:    docker compose exec -e TTS_ENGINE=supertonic app node dist/src/scripts/prepare-tts.js
//
// TTS_ENGINE here is only for this command: the app keeps the voice it has.
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { CommonModule } from '../common/common.module';
import { PrismaService } from '../common/prisma/prisma.service';
import { TtsService } from '../modules/tts/tts.service';

async function main() {
  const app = await NestFactory.createApplicationContext(CommonModule, {
    logger: ['error', 'warn'],
  });
  try {
    // Made by hand: as part of a module it would start its hourly job.
    const tts = new TtsService(app.get(ConfigService), app.get(PrismaService));
    console.log(`Suara: ${tts.version}`);
    const start = Date.now();
    await tts.prepareWeek((done, total, made) => {
      if (done % 10 && done !== total) return;
      const sec = Math.round((Date.now() - start) / 1000);
      console.log(`${done}/${total} baris (${made} baru dibuat, ${sec} dtk)`);
    });
    console.log('Selesai: audio minggu ini lengkap.');
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  console.error('Berhenti sebelum selesai. Jalankan lagi untuk melanjutkan.');
  process.exit(1);
});
