import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PromoterPortal } from '../auth/promoter-portal.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PortalActor, PromoterPortalService } from './promoter-portal.service';

type Req = { user: PortalActor };

/** Portal del promotor: solo los eventos que el admin le dio. El equipo de la boletera ve lo mismo y su margen. */
@ApiTags('Promoter portal')
@Controller('promoter')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@PromoterPortal()
export class PromoterPortalController {
  constructor(private portal: PromoterPortalService) {}

  // El gerente de recinto lee la lista y el resumen de los eventos de su organización (Adam, 25-12-2026), sin margen.
  @Get('events')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Eventos que puede ver quien pide' })
  events(@Request() req: Req) {
    return this.portal.listEvents(req.user);
  }

  @Get('events/:eventId/summary')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Ventas, zonas, aforo, entradas y ventas por día de un evento' })
  summary(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.portal.summary(req.user, eventId);
  }

  @Get('events/:eventId/buyer-types')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({
    summary: 'Boletos e importe por tipo de comprador (General, Niño, INAPAM…) y zona',
  })
  buyerTypes(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.portal.buyerTypes(req.user, eventId);
  }

  @Get('events/:eventId/sales-matrix')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({
    summary: 'Ventas cruzadas por zona, día, canal y tipo de comprador (sin cargo ni comisión)',
  })
  salesMatrix(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.portal.salesMatrix(req.user, eventId);
  }

  @Get('events/:eventId/sales.csv')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Ventas por orden en CSV (sin cargo por servicio ni comisión)' })
  async salesCsv(
    @Request() req: Req,
    @Param('eventId') eventId: string,
    @Res({ passthrough: true }) res?: { setHeader: (k: string, v: string) => void }
  ) {
    const csv = await this.portal.salesCsv(req.user, eventId);
    res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res?.setHeader('Content-Disposition', 'attachment; filename="ventas.csv"');
    // `toCsv` ya trae el BOM; ponerlo otra vez dejaba un carácter raro en el primer encabezado.
    return csv;
  }

  @Get('events/:eventId/statement')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Estado de cuenta del evento, línea por línea, con reserva y neto' })
  statement(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.portal.statement(req.user, eventId);
  }

  @Get('events/:eventId/statement.csv')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Estado de cuenta en CSV' })
  async statementCsv(
    @Request() req: Req,
    @Param('eventId') eventId: string,
    @Res({ passthrough: true }) res?: { setHeader: (k: string, v: string) => void }
  ) {
    const csv = await this.portal.statementCsv(req.user, eventId);
    res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res?.setHeader('Content-Disposition', 'attachment; filename="estado-de-cuenta.csv"');
    return csv;
  }
}

/** Alta de promotores desde el evento: solo el equipo de la boletera. */
@ApiTags('Promoter portal')
@Controller('events/:eventId/promoters')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class EventPromotersController {
  constructor(private portal: PromoterPortalService) {}

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Promotores con acceso a este evento' })
  list(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.portal.listPromoters(req.user, eventId);
  }

  @Post()
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Crear usuario de promotor (o darle este evento a uno que ya existe)' })
  create(
    @Request() req: Req,
    @Param('eventId') eventId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.portal.createPromoter(req.user, eventId, body ?? {});
  }

  @Post(':userId/password')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Darle una contraseña nueva al promotor' })
  resetPassword(
    @Request() req: Req,
    @Param('eventId') eventId: string,
    @Param('userId') userId: string
  ) {
    return this.portal.resetPromoterPassword(req.user, eventId, userId);
  }

  @Delete(':userId')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Quitarle el evento al promotor' })
  revoke(@Request() req: Req, @Param('eventId') eventId: string, @Param('userId') userId: string) {
    return this.portal.revokePromoter(req.user, eventId, userId);
  }
}
