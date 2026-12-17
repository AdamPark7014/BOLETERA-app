import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EventManagementModule } from '../event-management/event-management.module';
import { EventAiController } from './event-ai.controller';
import { EventPosterController } from './event-poster.controller';
import { EventAiService } from './event-ai.service';
import { EventAiClaude } from './event-ai.claude';

@Module({
  // `AuditService` llega por `CommonModule`, que es @Global.
  imports: [PrismaModule, EventManagementModule],
  controllers: [EventAiController, EventPosterController],
  providers: [EventAiService, EventAiClaude],
})
export class EventAiModule {}
