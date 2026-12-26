import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { OrganizationService } from './organization.service';
import type { RoleActor } from './team-role';

@ApiTags('Organization')
@ApiBearerAuth()
@Controller('organization')
@UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
export class OrganizationController {
  constructor(private orgService: OrganizationService) {}

  @Get('capabilities')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  capabilities(@Query('organizationId') orgId: string) {
    return this.orgService.getSaasCapabilities(orgId);
  }

  @Get(':orgId')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER', 'FINANCE')
  get(@Request() req: { user: RoleActor }, @Param('orgId') orgId: string) {
    if (req.user.role === 'FINANCE') return this.orgService.getOrganizationMoney(orgId);
    // La ficha completa trae ajustes internos y la cuenta del banco: solo administración.
    const administra = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';
    return administra
      ? this.orgService.getOrganization(orgId)
      : this.orgService.getOrganizationCard(orgId);
  }

  @Patch(':orgId')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  update(
    @Param('orgId') orgId: string,
    @Request() req: { user: { sub: string; role?: string } },
    @Body()
    body: Partial<{
      name: string;
      description: string;
      website: string;
      email: string;
      phone: string;
      commissionRate: number;
      allowResale: boolean;
      resaleCommission: number;
    }>
  ) {
    return this.orgService.updateOrganization(orgId, body ?? {}, req.user.sub, req.user.role);
  }

  @Get(':orgId/team')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  team(@Param('orgId') orgId: string) {
    return this.orgService.listTeam(orgId);
  }

  @Post(':orgId/team')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  invite(
    @Request() req: { user: RoleActor },
    @Param('orgId') orgId: string,
    @Body()
    body: {
      email: string;
      firstName: string;
      lastName: string;
      role: UserRole;
      password: string;
    }
  ) {
    return this.orgService.inviteTeamMember(orgId, body, req.user);
  }

  @Patch(':orgId/team/:userId')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  updateMember(
    @Request() req: { user: RoleActor },
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Body() body: { role?: UserRole; active?: boolean }
  ) {
    return this.orgService.updateTeamMember(orgId, userId, body, req.user);
  }

  @Get(':orgId/audit')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  audit(@Param('orgId') orgId: string, @Query('limit') limit?: string) {
    return this.orgService.getAuditLog(orgId, limit ? parseInt(limit, 10) : 50);
  }
}
