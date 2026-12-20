import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Header,
  Param,
  Body,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { CurrentUser } from '../auth/current-user.decorator';

/** Organización a la que se limita la búsqueda; SUPER_ADMIN cruza (null). */
function scopeOf(user: { role?: string; organizationId?: string | null }): string | null {
  if (user?.role === 'SUPER_ADMIN') return null;
  if (!user?.organizationId) throw new ForbiddenException('Organization access denied');
  return user.organizationId;
}
import { CampaignExecutionService } from './campaign-execution.service';
import type { ApplyDiscountDto, CreateCampaignDto } from './campaign.dto';
import { assertApplyDiscount, assertCreateCampaign } from './campaign-validate';

@ApiTags('Campaign Management')
@Controller('campaigns')
export class CampaignExecutionController {
  constructor(private campaignService: CampaignExecutionService) {}

  @Post('create/:organizationId/:eventId')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create campaign' })
  async createCampaign(
    @Param('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Body() data: CreateCampaignDto
  ) {
    return await this.campaignService.createCampaign(orgId, eventId, assertCreateCampaign(data));
  }

  @Get('list/:eventId')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List campaigns for event' })
  async listCampaigns(@Param('eventId') eventId: string) {
    return await this.campaignService.listCampaigns(eventId);
  }

  @Post(':campaignId/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Publish campaign' })
  async publishCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.publishCampaign(campaignId, scopeOf(user));
  }

  /** Public — checkout validates promo codes without staff JWT */
  @Post('validate-code')
  @ApiOperation({ summary: 'Validate presale code' })
  async validateCode(@Body() data: { code: string; eventId: string; userId: string }) {
    return await this.campaignService.validatePresaleCode(data.code, data.eventId, data.userId);
  }

  /** Public — pricing preview at checkout */
  @Post('apply-discount/:campaignId')
  @ApiOperation({ summary: 'Apply discount' })
  async applyDiscount(@Param('campaignId') campaignId: string, @Body() data: ApplyDiscountDto) {
    const body = assertApplyDiscount(data);
    return await this.campaignService.applyDiscount(campaignId, body.basePrice, body.quantity);
  }

  @Get(':campaignId/codes/export')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @Header('Content-Type', 'text/csv')
  @ApiOperation({ summary: 'Export presale codes CSV' })
  async exportCodes(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    const result = await this.campaignService.exportPresaleCodesCsv(campaignId, scopeOf(user));
    return result.csv;
  }

  @Get(':campaignId/analytics')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get campaign analytics' })
  async getAnalytics(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.getCampaignAnalytics(campaignId, scopeOf(user));
  }

  @Patch(':campaignId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update campaign (name, dates, cupo, descuento)' })
  async updateCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string,
    @Body()
    data: {
      name?: string;
      startsAt?: string;
      endsAt?: string;
      allocation?: number;
      quantityPerUser?: number;
      discountType?: 'percentage' | 'fixed';
      discountValue?: number;
    }
  ) {
    return await this.campaignService.updateCampaign(campaignId, scopeOf(user), data ?? {});
  }

  @Delete(':campaignId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete an unused campaign (used ones must be ended)' })
  async deleteCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.deleteCampaign(campaignId, scopeOf(user));
  }

  @Post(':campaignId/pause')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Pause campaign' })
  async pauseCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.pauseCampaign(campaignId, scopeOf(user));
  }

  @Post(':campaignId/resume')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Resume campaign' })
  async resumeCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.resumeCampaign(campaignId, scopeOf(user));
  }

  @Post(':campaignId/end')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'End campaign' })
  async endCampaign(
    @CurrentUser() user: { role?: string; organizationId?: string | null },
    @Param('campaignId') campaignId: string
  ) {
    return await this.campaignService.endCampaign(campaignId, scopeOf(user));
  }

  /** Public — storefront may list active promos */
  @Get('active/:eventId')
  @ApiOperation({ summary: 'Get active campaigns' })
  async getActiveCampaigns(@Param('eventId') eventId: string) {
    return await this.campaignService.getActiveCampaigns(eventId);
  }

  // Auditoría 19-12-2026: un ADMIN de cualquier organización regalaba puntos a cualquiera.
  @Post(':userId/loyalty/award')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Award loyalty points' })
  async awardPoints(
    @Param('userId') userId: string,
    @Body() data: { eventId: string; points: number }
  ) {
    return await this.campaignService.awardLoyaltyPoints(userId, data.eventId, data.points);
  }

  @Get(':userId/loyalty/balance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'CUSTOMER', 'PROMOTER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get loyalty balance' })
  async getLoyaltyBalance(
    @CurrentUser() user: { sub?: string; role?: string },
    @Param('userId') userId: string
  ) {
    // Cada quien ve sus puntos; solo SUPER_ADMIN ve los de otros.
    if (user?.role !== 'SUPER_ADMIN' && user?.sub !== userId) {
      throw new ForbiddenException('Solo puedes ver tus puntos');
    }
    return await this.campaignService.getLoyaltyBalance(userId);
  }
}
