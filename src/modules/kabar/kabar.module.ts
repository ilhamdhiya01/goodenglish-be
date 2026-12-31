import { Module } from '@nestjs/common';
import { PengingatModule } from '../pengingat/pengingat.module';
import { AdminKabarController, KabarController } from './kabar.controller';
import { KabarService } from './kabar.service';

@Module({
  imports: [PengingatModule],
  controllers: [AdminKabarController, KabarController],
  providers: [KabarService],
})
export class KabarModule {}
