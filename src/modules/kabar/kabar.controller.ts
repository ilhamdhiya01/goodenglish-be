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
} from '@nestjs/common';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import {
  type KabarAdminDto,
  type KabarSayaDto,
  PostKabarDto,
  PutKabarSayaDto,
} from './dto/kabar.dto';
import { KabarService } from './kabar.service';

// Admin › Kelola › Kirim pesan.
@Controller('admin/kabar')
@AccessAuth({ admin: true })
export class AdminKabarController {
  constructor(private readonly kabar: KabarService) {}

  @Get()
  @ResponseMessage('Messages retrieved')
  list(): Promise<KabarAdminDto> {
    return this.kabar.admin();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Message sent')
  send(@Body() dto: PostKabarDto): Promise<null> {
    return this.kabar.kirim(dto);
  }

  @Delete(':id')
  @ResponseMessage('Bubble removed')
  remove(@Param('id') id: string): Promise<null> {
    return this.kabar.hapusBalon(id);
  }
}

// Gegi's bubble on Rencana.
@Controller('me/kabar')
@AccessAuth()
export class KabarController {
  constructor(private readonly kabar: KabarService) {}

  @Get()
  @ResponseMessage('Message retrieved')
  mine(@CurrentAccess() access: AccessContext): Promise<KabarSayaDto | null> {
    return this.kabar.saya(access.tokenId);
  }

  @Put(':id')
  @ResponseMessage('Message marked')
  mark(
    @CurrentAccess() access: AccessContext,
    @Param('id') id: string,
    @Body() dto: PutKabarSayaDto,
  ): Promise<null> {
    return this.kabar.tandai(access.tokenId, id, dto.closed);
  }
}
