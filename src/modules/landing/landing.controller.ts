import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { type LandingSummaryDto, PostLandingEventDto } from './dto/landing.dto';
import { LandingService } from './landing.service';

@Controller()
export class LandingController {
  constructor(private readonly landing: LandingService) {}

  // Open to anyone: visitors have no session. It can only raise one of a
  // fixed set of daily totals, so it can't fill the database.
  @Post('landing/events')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Event counted')
  add(@Body() dto: PostLandingEventDto): Promise<null> {
    return this.landing.add(dto);
  }

  // Admin › Kelola › Ringkasan pelajar.
  @Get('admin/landing')
  @AccessAuth({ admin: true })
  @ResponseMessage('Landing summary retrieved')
  summary(): Promise<LandingSummaryDto> {
    return this.landing.summary();
  }
}
