import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module';
import { AdminModule } from './modules/admin/admin.module';
import { AiModule } from './modules/ai/ai.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { KabarModule } from './modules/kabar/kabar.module';
import { LandingModule } from './modules/landing/landing.module';
import { LaporanModule } from './modules/laporan/laporan.module';
import { ListeningModule } from './modules/listening/listening.module';
import { NgobrolModule } from './modules/ngobrol/ngobrol.module';
import { PengingatModule } from './modules/pengingat/pengingat.module';
import { ReadingModule } from './modules/reading/reading.module';
import { RencanaModule } from './modules/rencana/rencana.module';
import { ProgressModule } from './modules/progress/progress.module';
import { RoleplayModule } from './modules/roleplay/roleplay.module';
import { SimulasiModule } from './modules/simulasi/simulasi.module';
import { SttModule } from './modules/stt/stt.module';
import { TtsModule } from './modules/tts/tts.module';
import { VitalsModule } from './modules/vitals/vitals.module';

@Module({
  imports: [
    CommonModule,
    HealthModule,
    AuthModule,
    ProgressModule,
    AdminModule,
    AiModule,
    RoleplayModule,
    ListeningModule,
    ReadingModule,
    RencanaModule,
    KabarModule,
    LandingModule,
    LaporanModule,
    NgobrolModule,
    PengingatModule,
    SimulasiModule,
    SttModule,
    TtsModule,
    VitalsModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
