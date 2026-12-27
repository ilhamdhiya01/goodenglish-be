import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { CurrentAccess } from '../../common/decorators/current-access.decorator';
import type { AccessContext } from '../../common/types/access-context';
import { TtsQueryDto } from './dto/tts-query.dto';
import { TtsService } from './tts.service';

export const TTS_VERSION_HEADER = 'X-TTS-Version';

// Audio for a speaker button: GET /tts?text=&voice=&speed=&v= → audio/mpeg.
// @Res() keeps ResponseInterceptor from wrapping the file; errors still go
// through HttpExceptionFilter as normal JSON.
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
    const { version } = this.tts;
    res.set(TTS_VERSION_HEADER, version);
    // Kept for good only under its own version. A tab from before a change of
    // voice asks with the old one (or, older still, none, which was Kokoro):
    // keeping that answer would leave the wrong voice there for a year.
    res.set(
      'Cache-Control',
      (q.v ?? 'kokoro') === version
        ? 'private, max-age=31536000, immutable'
        : 'no-store',
    );
    res.type('audio/mpeg').sendFile(file);
  }
}
