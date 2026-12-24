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
  HasilSpeakingIbtDto,
  HasilWritingIbtDto,
  NilaiSpeakingIbtDto,
  NilaiWritingIbtDto,
} from './dto/nilai-ibt.dto';
import {
  HasilSpeakingDto,
  HasilWritingDto,
  NilaiSpeakingDto,
  NilaiWritingDto,
} from './dto/nilai-ielts.dto';
import { NilaiIbtService } from './nilai-ibt.service';
import { NilaiIeltsService } from './nilai-ielts.service';
import {
  BATAS_IBT,
  BatasUnggahGuard,
  byteMaks,
  byteUntuk,
  REKAMAN_MAKS,
  REKAMAN_MAKS_IBT,
} from './rekaman';

type Unggahan = Record<string, UploadedAudio[]> | undefined;

// rekaman1 … rekaman<jumlah>: the field name says which question it answers.
// Kept in memory only. multer's cap per file is a little higher than the
// longest answer's, so a slightly-too-big file still gets our own error code.
const unggahRekaman = (jumlah: number, byteTerbesar: number) =>
  FileFieldsInterceptor(
    Array.from({ length: jumlah }, (_, i) => ({
      name: `rekaman${i + 1}`,
      maxCount: 1,
    })),
    {
      limits: {
        fileSize: byteTerbesar + 512_000,
        files: jumlah,
        fields: 1,
        fieldSize: 64_000,
      },
    },
  );

const perSoal = (files: Unggahan) =>
  new Map(
    Object.entries(files ?? {}).map(([nama, [file]]) => [
      Number(nama.slice('rekaman'.length)),
      file,
    ]),
  );

@Controller('simulasi')
@AccessAuth()
export class SimulasiController {
  constructor(
    private readonly ielts: NilaiIeltsService,
    private readonly ibt: NilaiIbtService,
  ) {}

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
  // (JSON text) and `rekaman<n>` for each question that was answered.
  @Post('ielts/speaking')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('IELTS speaking scored')
  @UseGuards(BatasUnggahGuard)
  @UseInterceptors(unggahRekaman(REKAMAN_MAKS, byteMaks(2)))
  speaking(
    @CurrentAccess() access: AccessContext,
    @UploadedFiles() files: Unggahan,
    @Body() dto: NilaiSpeakingDto,
  ): Promise<HasilSpeakingDto> {
    return this.ielts.speaking(access, dto, perSoal(files));
  }

  // One Writing task, one quota unit.
  @Post('ibt/writing')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('TOEFL iBT writing scored')
  ibtWriting(
    @CurrentAccess() access: AccessContext,
    @Body() dto: NilaiWritingIbtDto,
  ): Promise<HasilWritingIbtDto> {
    return this.ibt.writing(access, dto);
  }

  // One whole Speaking test, one quota unit; the same form as IELTS.
  @Post('ibt/speaking')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('TOEFL iBT speaking scored')
  @UseGuards(BatasUnggahGuard)
  @UseInterceptors(
    unggahRekaman(REKAMAN_MAKS_IBT, byteUntuk(BATAS_IBT.detik.wawancara)),
  )
  ibtSpeaking(
    @CurrentAccess() access: AccessContext,
    @UploadedFiles() files: Unggahan,
    @Body() dto: NilaiSpeakingIbtDto,
  ): Promise<HasilSpeakingIbtDto> {
    return this.ibt.speaking(access, dto, perSoal(files));
  }
}
