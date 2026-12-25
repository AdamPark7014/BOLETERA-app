import { Controller, Get, Header, Param, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { OrgScopedRequest } from '../auth/org-access.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { HOLD_MAP_ROLES, HoldMapService } from './hold-map.service';

@ApiTags('Hold map')
@Controller('hold-map')
@UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
@ApiBearerAuth()
export class HoldMapController {
  constructor(private holdMap: HoldMapService) {}

  @Get('events/:eventId')
  @Roles(...HOLD_MAP_ROLES)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Plano de apartados: quién tiene cada butaca y cuánto le queda' })
  read(
    @Param('eventId') eventId: string,
    @CurrentUser() user: { sub: string; role?: string },
    @Req() req: OrgScopedRequest
  ) {
    // La organización es la del evento, ya contrastada por `EventOrgAccessGuard` con la del token.
    return this.holdMap.read(eventId, req.scopedOrganizationId!, {
      userId: user.sub,
      role: user.role,
    });
  }
}
