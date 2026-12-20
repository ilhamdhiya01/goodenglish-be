import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from '@nestjs/common';

import { AccessAuth } from '../../common/decorators/access-auth.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { WordMeaningQueryDto } from './dto/reading.dto';
import { UpdateWordNoteDto, WordNoteDto } from './dto/word-note.dto';
import { WordNoteService } from './word-note.service';

// Admin › Kelola › Bacaan › Penjelasan kata: explanations Gemini wrote for
// words learners saved, to correct or remove one.
@Controller('admin/word-notes')
@AccessAuth({ admin: true })
export class AdminWordNotesController {
  constructor(private readonly notes: WordNoteService) {}

  @Get()
  @ResponseMessage('Word notes retrieved successfully')
  list(@Query() q: WordMeaningQueryDto): Promise<WordNoteDto[]> {
    return this.notes.adminList(q);
  }

  @Patch(':id')
  @ResponseMessage('Word note updated')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateWordNoteDto,
  ): Promise<WordNoteDto> {
    return this.notes.adminUpdate(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Word note deleted')
  async remove(@Param('id') id: string): Promise<null> {
    await this.notes.adminRemove(id);
    return null;
  }
}
