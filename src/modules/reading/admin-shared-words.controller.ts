import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import {
  AdminSharedWordQueryDto,
  CreateSharedWordDto,
  SharedWordDto,
  UpdateSharedWordDto,
} from './dto/shared-word.dto';
import { SharedWordService } from './shared-word.service';

// Admin: add a word from Bacaan for every learner of a level, and manage them
// (Admin › Kelola › Bacaan › Kata bersama).
@Controller('admin/shared-words')
@AccessAuth({ admin: true })
export class AdminSharedWordsController {
  constructor(private readonly words: SharedWordService) {}

  @Get()
  @ResponseMessage('Shared words retrieved successfully')
  list(@Query() q: AdminSharedWordQueryDto): Promise<SharedWordDto[]> {
    return this.words.adminList(q);
  }

  @Post()
  @ResponseMessage('Shared word added')
  create(
    @CurrentAccess() access: AccessContext,
    @Body() dto: CreateSharedWordDto,
  ): Promise<SharedWordDto> {
    return this.words.create(access, dto);
  }

  @Patch(':id')
  @ResponseMessage('Shared word updated')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSharedWordDto,
  ): Promise<SharedWordDto> {
    return this.words.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Shared word deleted')
  async remove(@Param('id') id: string): Promise<null> {
    await this.words.remove(id);
    return null;
  }
}
