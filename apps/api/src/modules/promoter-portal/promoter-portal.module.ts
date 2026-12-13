import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EventPromotersController, PromoterPortalController } from './promoter-portal.controller';
import { PromoterPortalService } from './promoter-portal.service';

@Module({
  imports: [PrismaModule],
  controllers: [PromoterPortalController, EventPromotersController],
  providers: [PromoterPortalService],
})
export class PromoterPortalModule {}
