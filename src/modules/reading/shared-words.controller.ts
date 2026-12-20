import { Controller, Get, Query } from '@nestjs/common';

import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import type { AccessContext } from '../../common/types/access-context';
import { SharedWordDto, SharedWordQueryDto } from './dto/shared-word.dto';
import { SharedWordService } from './shared-word.service';

// Learners: the words an admin added from Bacaan for a level ("Dari bacaan").
@Controller('vocab')
@AccessAuth()
export class SharedWordsController {
  constructor(private readonly words: SharedWordService) {}

  @Get('shared-words')
  @ResponseMessage('Shared words retrieved successfully')
  list(
    @CurrentAccess() access: AccessContext,
    @Query() q: SharedWordQueryDto,
  ): Promise<SharedWordDto[]> {
    return this.words.list(access, q.level);
  }
}
