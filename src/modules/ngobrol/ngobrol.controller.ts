import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
  NgobrolHelpDto,
  NgobrolPassDto,
  NgobrolPauseDto,
  NgobrolTextDto,
  NgobrolTimeDto,
  NgobrolUsageDto,
  ResumeNgobrolDto,
  StartNgobrolDto,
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
  ): Promise<NgobrolPauseDto> {
    return this.ngobrol.pause(access, id);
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

  // What the learner said, written down by our own Whisper: Google's text
  // leaves words out. Nothing of it is kept.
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
  ): Promise<NgobrolTimeDto> {
    return this.ngobrol.end(access, id);
  }
}
