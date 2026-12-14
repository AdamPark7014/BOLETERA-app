import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PaymentModule } from '../payment/payment.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SeasonBuyerController } from './season-buyer.controller';
import { SeasonCheckoutService } from './season-checkout.service';
import { SeasonController } from './season.controller';
import { SeasonService } from './season.service';

@Module({
  imports: [PrismaModule, AuthModule, PaymentModule],
  controllers: [SeasonBuyerController, SeasonController],
  providers: [SeasonService, SeasonCheckoutService],
  exports: [SeasonService, SeasonCheckoutService],
})
export class SeasonModule {}
