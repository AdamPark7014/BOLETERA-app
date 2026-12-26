import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { CampaignExecutionModule } from '../campaign-execution/campaign-execution.module';
import { ChannelManagementModule } from '../channel-management/channel-management.module';
import { FraudModule } from '../fraud/fraud.module';
import { NotificationModule } from '../notification/notification.module';
import { PaymentModule } from '../payment/payment.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { BuyerSelfServiceService } from './buyer-self-service.service';
import { OrdersController } from './orders.controller';
import { OrderDeviceService } from './order-device.service';
import { OrdersService } from './orders.service';
import { PaidDeliveryController } from './paid-delivery.controller';
import { PaidDeliveryService } from './paid-delivery.service';

@Module({
  imports: [
    AuthModule,
    BillingModule,
    CampaignExecutionModule,
    ChannelManagementModule,
    PricingModule,
    FraudModule,
    NotificationModule,
    PaymentModule,
    InventoryModule,
  ],
  controllers: [OrdersController, PaidDeliveryController],
  providers: [OrdersService, BuyerSelfServiceService, OrderDeviceService, PaidDeliveryService],
  exports: [OrdersService, BuyerSelfServiceService, OrderDeviceService],
})
export class OrdersModule {}
