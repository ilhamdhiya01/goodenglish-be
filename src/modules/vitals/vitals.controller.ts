import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { PostVitalsDto } from './dto/vitals.dto';
import { VitalsService } from './vitals.service';

// Page speed reported by the app (one page view per call). Signed-in only,
// so it isn't an open write endpoint; who sent it is not stored.
@Controller('vitals')
@AccessAuth()
export class VitalsController {
  constructor(private readonly vitals: VitalsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Vitals saved')
  add(@Body() dto: PostVitalsDto): Promise<{ saved: number }> {
    return this.vitals.add(dto);
  }
}
