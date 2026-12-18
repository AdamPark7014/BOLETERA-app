import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CampaignExecutionModule } from '../campaign-execution/campaign-execution.module';
import { NotificationModule } from '../notification/notification.module';
import { PrismaModule } from '../prisma/prisma.module';
import { WaitlistModule } from '../waitlist/waitlist.module';
import { BanorteReconciliationService } from './banorte-reconciliation.service';
import { EventCancellationService } from './event-cancellation.service';
import { PaymentIdempotencyWiring } from './payment-idempotency.wiring';
import { PaymentService } from './payment.service';
import { PaymentGatewayService } from './payment-gateway.service';
import { PaymentController } from './payment.controller';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    NotificationModule,
    CampaignExecutionModule,
    WaitlistModule,
  ],
  controllers: [PaymentController],
  providers: [
    PaymentIdempotencyWiring,
    EventCancellationService,
    PaymentService,
    PaymentGatewayService,
    BanorteReconciliationService,
  ],
  exports: [
    EventCancellationService,
    PaymentService,
    PaymentGatewayService,
    BanorteReconciliationService,
  ],
})
export class PaymentModule {}
