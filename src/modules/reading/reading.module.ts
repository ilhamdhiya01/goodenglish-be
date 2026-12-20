import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AdminReadingController } from './admin-reading.controller';
import { AdminWordMeaningsController } from './admin-word-meanings.controller';
import { AdminWordNotesController } from './admin-word-notes.controller';
import { ReadingController } from './reading.controller';
import { ReadingService } from './reading.service';
import { WordLookupService } from './word-lookup.service';
import { WordNoteService } from './word-note.service';

@Module({
  imports: [AiModule],
  controllers: [
    ReadingController,
    AdminReadingController,
    AdminWordMeaningsController,
    AdminWordNotesController,
  ],
  providers: [ReadingService, WordLookupService, WordNoteService],
})
export class ReadingModule {}
