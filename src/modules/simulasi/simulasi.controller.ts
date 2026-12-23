import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import type { UploadedAudio } from '../stt/stt.service';
import {
  HasilSpeakingDto,
  HasilWritingDto,
  NilaiSpeakingDto,
  NilaiWritingDto,
} from './dto/nilai-ielts.dto';
import { NilaiIeltsService } from './nilai-ielts.service';
import { BatasUnggahGuard, byteMaks, REKAMAN_MAKS } from './rekaman';

// rekaman1 … rekaman15: the field name says which question it answers.
const KOLOM = Array.from({ length: REKAMAN_MAKS }, (_, i) => ({
  name: `rekaman${i + 1}`,
  maxCount: 1,
}));

@Controller('simulasi')
@AccessAuth()
export class SimulasiController {
  constructor(private readonly ielts: NilaiIeltsService) {}

  // One Writing task, one quota unit.
  @Post('ielts/writing')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('IELTS writing scored')
  writing(
    @CurrentAccess() access: AccessContext,
    @Body() dto: NilaiWritingDto,
  ): Promise<HasilWritingDto> {
    return this.ielts.writing(access, dto);
  }

  // One whole Speaking test, one quota unit. multipart/form-data: `soal`
  // (JSON text) and `rekaman<n>` for each question that was answered. Kept in
  // memory only. multer's cap per file is a little higher than the longest
  // part's, so a slightly-too-big file still gets our own error code.
  @Post('ielts/speaking')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('IELTS speaking scored')
  @UseGuards(BatasUnggahGuard)
  @UseInterceptors(
    FileFieldsInterceptor(KOLOM, {
      limits: {
        fileSize: byteMaks(2) + 512_000,
        files: REKAMAN_MAKS,
        fields: 1,
        fieldSize: 64_000,
      },
    }),
  )
  speaking(
    @CurrentAccess() access: AccessContext,
    @UploadedFiles() files: Record<string, UploadedAudio[]> | undefined,
    @Body() dto: NilaiSpeakingDto,
  ): Promise<HasilSpeakingDto> {
    const perSoal = new Map(
      Object.entries(files ?? {}).map(([nama, [file]]) => [
        Number(nama.slice('rekaman'.length)),
        file,
      ]),
    );
    return this.ielts.speaking(access, dto, perSoal);
  }
}
