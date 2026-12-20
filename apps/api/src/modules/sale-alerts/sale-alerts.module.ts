import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SaleAlertsAdminController, SaleAlertsController } from './sale-alerts.controller';
import { SaleAlertsService } from './sale-alerts.service';

@Module({
  imports: [PrismaModule, NotificationModule],
  controllers: [SaleAlertsController, SaleAlertsAdminController],
  providers: [SaleAlertsService],
})
export class SaleAlertsModule {}
