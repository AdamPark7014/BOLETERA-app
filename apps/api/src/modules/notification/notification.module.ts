import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { MailService } from './mail.service';
import { NotificationOutboxService } from './notification-outbox.service';
import { NOTIFICATION_QUEUE, NotificationService } from './notification.service';
import { NotificationProcessor } from './notification.processor';
import { TicketPdfService } from './ticket-pdf.service';

@Module({
  imports: [ConfigModule, PrismaModule, BullModule.registerQueue({ name: NOTIFICATION_QUEUE })],
  providers: [
    NotificationService,
    NotificationOutboxService,
    NotificationProcessor,
    MailService,
    TicketPdfService,
  ],
  exports: [NotificationService, NotificationOutboxService, TicketPdfService, MailService],
})
export class NotificationModule {}
