import { Module } from '@nestjs/common';
import { PengingatController } from './pengingat.controller';
import { PengingatService } from './pengingat.service';

@Module({
  controllers: [PengingatController],
  providers: [PengingatService],
  exports: [PengingatService],
})
export class PengingatModule {}
