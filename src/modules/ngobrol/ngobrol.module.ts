import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { SttModule } from '../stt/stt.module';
import { NgobrolController } from './ngobrol.controller';
import { NgobrolService } from './ngobrol.service';

@Module({
  // AiSettingsService (the Gemini key) comes from AiModule.
  imports: [AiModule, SttModule],
  controllers: [NgobrolController],
  providers: [NgobrolService],
})
export class NgobrolModule {}
