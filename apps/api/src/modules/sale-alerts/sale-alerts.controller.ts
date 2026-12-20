import { Body, Controller, Delete, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SaleAlertsService } from './sale-alerts.service';

type AuthedRequest = { user: { sub: string } };

/** «Avísame cuando abra la venta», del lado del comprador. */
@ApiTags('Sale alerts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/sale-alerts')
export class SaleAlertsController {
  constructor(private readonly alerts: SaleAlertsService) {}

  @Get()
  list(@Request() req: AuthedRequest) {
    return this.alerts.list(req.user.sub);
  }

  @Post(':eventId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  add(@Request() req: AuthedRequest, @Param('eventId') eventId: string) {
    return this.alerts.add(req.user.sub, eventId);
  }

  @Delete(':eventId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  remove(@Request() req: AuthedRequest, @Param('eventId') eventId: string) {
    return this.alerts.remove(req.user.sub, eventId);
  }
}

/** Del lado del promotor: cuántos esperan y mandar el aviso (apagado por omisión). */
@ApiTags('Sale alerts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
@Controller('admin/events/:eventId/sale-alerts')
export class SaleAlertsAdminController {
  constructor(private readonly alerts: SaleAlertsService) {}

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  audience(@Param('eventId') eventId: string) {
    return this.alerts.audience(eventId);
  }

  /** `{ send?: boolean }` */
  @Post('notify')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  notify(
    @Request() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Body() body: { send?: boolean }
  ) {
    return this.alerts.notify(eventId, body ?? {}, { userId: req.user.sub });
  }
}
