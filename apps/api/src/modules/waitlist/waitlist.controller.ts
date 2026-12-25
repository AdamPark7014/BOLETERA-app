import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { WaitlistService } from './waitlist.service';

@ApiTags('Waitlist')
@Controller('waitlist')
export class WaitlistController {
  constructor(private waitlist: WaitlistService) {}

  @Post('join')
  join(
    @Body()
    body: {
      eventId: string;
      email: string;
      phone?: string;
      firstName?: string;
      lastName?: string;
      quantity?: number;
      offerId?: string;
    }
  ) {
    return this.waitlist.join(body);
  }

  @Get('event/:eventId')
  // Auditoría 19-12-2026: sin esto se leían colas (correo, teléfono, enlace de
  // reclamo) y se mandaban correos en eventos de otra organización.
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  // El gerente de recinto no ve compradores (Adam, 25-12-2026); los totales los tiene en `stats`.
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  listEvent(@Param('eventId') eventId: string, @Query('status') status?: string) {
    return this.waitlist.listByEvent(eventId, status);
  }

  @Get('organization/:orgId')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  listOrg(@Param('orgId') orgId: string) {
    return this.waitlist.listByOrganization(orgId);
  }

  @Get('event/:eventId/stats')
  // Auditoría 19-12-2026: sin esto se leían colas (correo, teléfono, enlace de
  // reclamo) y se mandaban correos en eventos de otra organización.
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  stats(@Param('eventId') eventId: string) {
    return this.waitlist.stats(eventId);
  }

  @Post('event/:eventId/notify')
  // Auditoría 19-12-2026: sin esto se leían colas (correo, teléfono, enlace de
  // reclamo) y se mandaban correos en eventos de otra organización.
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  notify(@Param('eventId') eventId: string, @Query('limit') limit?: string) {
    return this.waitlist.notifyBatch(eventId, limit ? parseInt(limit, 10) : 50);
  }

  @Get('claim/:token')
  getByClaimToken(@Param('token') token: string) {
    return this.waitlist.getByClaimToken(token);
  }

  @Post('claim/:token/convert')
  convertClaim(@Param('token') token: string) {
    return this.waitlist.convertClaim(token);
  }
}
