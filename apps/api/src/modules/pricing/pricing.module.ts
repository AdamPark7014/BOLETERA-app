import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CampaignExecutionModule } from '../campaign-execution/campaign-execution.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PricingRecommendationsService } from './pricing-recommendations.service';
import { PricingService } from './pricing.service';
import { PricingController } from './pricing.controller';
import { ChargeRulesController } from './charge-rules.controller';
import { ChargeRulesAdminService } from './charge-rules-admin.service';

@Module({
  imports: [PrismaModule, AuthModule, CampaignExecutionModule],
  controllers: [PricingController, ChargeRulesController],
  providers: [PricingService, PricingRecommendationsService, ChargeRulesAdminService],
  exports: [PricingService],
})
export class PricingModule {}
