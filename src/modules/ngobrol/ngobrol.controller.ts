import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import {
  HelpNgobrolDto,
  type NgobrolCorrection,
  NgobrolHelpDto,
  NgobrolNotesDto,
  NgobrolPassDto,
  NgobrolPauseDto,
  NgobrolTalkDto,
  NgobrolTextDto,
  NgobrolTimeDto,
  NgobrolUsageDto,
  RemovedNgobrolDto,
  ResumeNgobrolDto,
  StartNgobrolDto,
  TalkNgobrolDto,
  TranscribeNgobrolDto,
} from './dto/ngobrol.dto';
import { STT_MAX_BYTES, type UploadedAudio } from '../stt/stt.service';
import { NgobrolService } from './ngobrol.service';

// "Ngobrol Live": live voice chat with the AI. The voice goes straight from
// the browser to Google; these endpoints hand out the passes and keep the
// clock and the weekly quota.
@Controller('ngobrol')
@AccessAuth()
export class NgobrolController {
  constructor(private readonly ngobrol: NgobrolService) {}

  @Get('usage')
  @ResponseMessage('Ngobrol usage retrieved successfully')
  usage(@CurrentAccess() access: AccessContext): Promise<NgobrolUsageDto> {
    return this.ngobrol.usage(access);
  }

  @Get('sessions')
  @ResponseMessage('Ngobrol history retrieved successfully')
  history(@CurrentAccess() access: AccessContext): Promise<NgobrolTalkDto[]> {
    return this.ngobrol.history(access);
  }

  @Delete('sessions/:id')
  @ResponseMessage('Ngobrol session deleted')
  forget(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
  ): Promise<void> {
    return this.ngobrol.forget(access, id);
  }

  @Post('sessions')
  @ResponseMessage('Ngobrol session started')
  start(
    @CurrentAccess() access: AccessContext,
    @Body() dto: StartNgobrolDto,
  ): Promise<NgobrolPassDto> {
    return this.ngobrol.start(access, dto);
  }

  @Post('sessions/:id/pause')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol session paused')
  pause(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: TalkNgobrolDto,
  ): Promise<NgobrolPauseDto> {
    return this.ngobrol.pause(access, id, dto);
  }

  @Post('sessions/:id/resume')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol session resumed')
  resume(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: ResumeNgobrolDto,
  ): Promise<NgobrolPassDto> {
    return this.ngobrol.resume(access, id, dto);
  }

  @Post('sessions/:id/help')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol help created')
  help(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: HelpNgobrolDto,
  ): Promise<NgobrolHelpDto> {
    return this.ngobrol.help(access, id, dto);
  }

  // What the learner said, written down from a recording by Gemini (our own
  // Whisper when that fails). The sound is not kept.
  @Post('sessions/:id/transcribe')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol speech transcribed')
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: STT_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  transcribe(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @UploadedFile() file: UploadedAudio | undefined,
    @Body() dto: TranscribeNgobrolDto,
  ): Promise<NgobrolTextDto> {
    return this.ngobrol.transcribe(access, id, file, dto.draft === '1');
  }

  @Post('sessions/:id/end')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol session ended')
  end(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: TalkNgobrolDto,
  ): Promise<NgobrolTimeDto> {
    return this.ngobrol.end(access, id, dto);
  }

  // Made in the background when the talk ends; this waits for them, or makes
  // them again when that failed.
  @Post('sessions/:id/notes')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol notes retrieved successfully')
  notes(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
  ): Promise<NgobrolNotesDto> {
    return this.ngobrol.notes(access, id);
  }

  @Put('sessions/:id/removed')
  @ResponseMessage('Ngobrol corrections updated')
  remove(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: RemovedNgobrolDto,
  ): Promise<void> {
    return this.ngobrol.remove(access, id, dto);
  }

  // Hands the corrections to "Buku kesalahanku", the first time only: two
  // devices must not save them twice.
  @Post('sessions/:id/mistakes')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Ngobrol mistakes taken')
  mistakes(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
  ): Promise<NgobrolCorrection[]> {
    return this.ngobrol.mistakes(access, id);
  }
}
