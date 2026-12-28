import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import {
  NgobrolPassDto,
  NgobrolTimeDto,
  NgobrolUsageDto,
  ResumeNgobrolDto,
  StartNgobrolDto,
} from './dto/ngobrol.dto';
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
  ): Promise<NgobrolTimeDto> {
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
