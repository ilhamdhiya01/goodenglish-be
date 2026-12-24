import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { NilaiIbtService } from './nilai-ibt.service';
import { NilaiIeltsService } from './nilai-ielts.service';
import { SimulasiController } from './simulasi.controller';

@Module({
  // The Gemini settings and the daily quota are Tanya AI's.
  imports: [AiModule],
  controllers: [SimulasiController],
  providers: [NilaiIeltsService, NilaiIbtService],
})
export class SimulasiModule {}
