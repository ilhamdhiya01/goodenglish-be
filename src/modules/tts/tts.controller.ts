import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import type { AccessContext } from '../../common/types/access-context';
import { TtsQueryDto } from './dto/tts-query.dto';
import { TtsService } from './tts.service';

// Kokoro audio for a speaker button: GET /tts?text=&voice=&speed= →
// audio/mpeg. @Res() keeps ResponseInterceptor from wrapping the file;
// errors still go through HttpExceptionFilter as normal JSON.
@Controller('tts')
@AccessAuth()
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  @Get()
  async speak(
    @CurrentAccess() access: AccessContext,
    @Query() q: TtsQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    this.tts.assertRate(access.tokenId);
    const file = await this.tts.audio(q.text, q.voice, q.speed);
    // The same text, voice and speed always sound the same.
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.type('audio/mpeg').sendFile(file);
  }
}
