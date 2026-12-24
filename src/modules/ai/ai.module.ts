import { Module } from '@nestjs/common';
import { AdminAiSettingsController } from './admin-ai-settings.controller';
import { AiConversationsService } from './ai-conversations.service';
import { AiQuotaService } from './ai-quota.service';
import { AiRouterService } from './ai-router.service';
import { AiSettingsService } from './ai-settings.service';
import { CheckSentencesService } from './check-sentences.service';
import { GeminiJsonService } from './gemini-json.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  controllers: [AiController, AdminAiSettingsController],
  providers: [
    AiService,
    AiQuotaService,
    AiSettingsService,
    AiRouterService,
    AiConversationsService,
    GeminiJsonService,
    CheckSentencesService,
  ],
  // RoleplayModule picks its model the same way (AiRouterService).
  exports: [
    AiSettingsService,
    AiRouterService,
    GeminiJsonService,
    AiQuotaService,
  ],
})
export class AiModule {}
