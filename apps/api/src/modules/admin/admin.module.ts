import { InventoryModule } from '../inventory/inventory.module';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationModule } from '../notification/notification.module';
import { PaymentModule } from '../payment/payment.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { ResaleModule } from '../resale/resale.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { ResaleListingsController } from './resale-listings.controller';
import { ResaleListingsService } from './resale-listings.service';

@Module({
  imports: [
    AuthModule,
    PaymentModule,
    NotificationModule,
    ReconciliationModule,
    ResaleModule,
    InventoryModule,
  ],
  controllers: [AdminController, CustomersController, ResaleListingsController],
  providers: [AdminService, CustomersService, ResaleListingsService],
})
export class AdminModule {}
