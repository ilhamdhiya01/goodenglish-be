import { Body, Controller, Delete, Put } from '@nestjs/common';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import { PutPengingatDto } from './dto/pengingat.dto';
import { PengingatService } from './pengingat.service';

// "Pengingat belajar" of this device (session).
@Controller('me/pengingat')
@AccessAuth()
export class PengingatController {
  constructor(private readonly pengingat: PengingatService) {}

  @Put()
  @ResponseMessage('Reminder saved')
  async save(
    @CurrentAccess() access: AccessContext,
    @Body() dto: PutPengingatDto,
  ): Promise<null> {
    await this.pengingat.save(access.sessionId, dto);
    return null;
  }

  @Delete()
  @ResponseMessage('Reminder removed')
  async remove(@CurrentAccess() access: AccessContext): Promise<null> {
    await this.pengingat.remove(access.sessionId);
    return null;
  }
}
