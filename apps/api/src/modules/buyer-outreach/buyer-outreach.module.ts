import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationModule } from '../notification/notification.module';
import { OrdersModule } from '../orders/orders.module';
import { PrismaModule } from '../prisma/prisma.module';
import { BuyerOutreachController } from './buyer-outreach.controller';
import { BuyerOutreachService } from './buyer-outreach.service';

@Module({
  imports: [PrismaModule, NotificationModule, OrdersModule, InventoryModule],
  controllers: [BuyerOutreachController],
  providers: [BuyerOutreachService],
})
export class BuyerOutreachModule {}
