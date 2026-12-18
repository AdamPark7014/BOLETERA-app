import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  EventSeriesService,
  type ExtendInput,
  type PreviewInput,
  type SeriesPatch,
} from './event-series.service';
import { EventDatesService, type AddDatesInput, type UpdateDateInput } from './event-dates.service';

/**
 * Series y vista previa de recurrencia para el panel (`apps/admin/lib/scheduling-api`).
 * Mismas guardas que `events/manage`; todo se acota a la organización del usuario.
 */
@ApiTags('Event Management')
@Controller('events/schedule')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class EventSeriesController {
  constructor(
    private series: EventSeriesService,
    private dates: EventDatesService
  ) {}

  @Get('series')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Series y residencias de la organización' })
  async listSeries(@CurrentUser('organizationId') orgId: string) {
    return await this.series.listSeries(orgId);
  }

  @Get('series/:seriesId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Detalle de una serie con sus fechas' })
  async getSeries(
    @CurrentUser('organizationId') orgId: string,
    @Param('seriesId') seriesId: string
  ) {
    return await this.series.getSeries(orgId, seriesId);
  }

  @Patch('series/:seriesId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Cambiar nombre, descripción o estado de la serie' })
  async updateSeries(
    @CurrentUser('organizationId') orgId: string,
    @Param('seriesId') seriesId: string,
    @Body() body: SeriesPatch
  ) {
    return await this.series.updateSeries(orgId, seriesId, body);
  }

  @Post('series/:seriesId/extend')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Agregar fechas con la regla y plantilla guardadas' })
  async extendSeries(
    @CurrentUser('organizationId') orgId: string,
    @Param('seriesId') seriesId: string,
    @Body() body: ExtendInput
  ) {
    return await this.series.extendSeries(orgId, seriesId, body);
  }

  // ==================== FECHAS ====================

  @Post('series/from-event')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Convertir un evento suelto en uno con varias fechas' })
  async fromEvent(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Body() body: { eventId: string }
  ) {
    return await this.dates.fromEvent(orgId, body?.eventId ?? '', userId);
  }

  @Post('series/:seriesId/dates')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Agregar fechas copiando una existente' })
  async addDates(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('seriesId') seriesId: string,
    @Body() body: AddDatesInput
  ) {
    return await this.dates.addDates(orgId, seriesId, body, userId);
  }

  @Patch('series/:seriesId/dates/:eventId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Cambiar una sola fecha: día, recinto, precios, venta, marca' })
  async updateDate(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('seriesId') seriesId: string,
    @Param('eventId') eventId: string,
    @Body() body: UpdateDateInput
  ) {
    return await this.dates.updateDate(orgId, seriesId, eventId, body ?? {}, userId);
  }

  @Delete('series/:seriesId/dates/:eventId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Quitar una fecha en borrador que nunca tuvo compras' })
  async removeDraft(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('seriesId') seriesId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.dates.removeDraft(orgId, seriesId, eventId, userId);
  }

  @Post('series/:seriesId/dates/:eventId/detach')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Separar una fecha como evento aparte' })
  async detach(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('seriesId') seriesId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.dates.detach(orgId, seriesId, eventId, userId);
  }

  @Get('series/:seriesId/candidates')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Eventos sueltos con el mismo cartel que se pueden juntar' })
  async candidates(
    @CurrentUser('organizationId') orgId: string,
    @Param('seriesId') seriesId: string
  ) {
    return await this.dates.candidates(orgId, seriesId);
  }

  @Post('series/:seriesId/attach')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Juntar eventos existentes como fechas de este' })
  async attach(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('seriesId') seriesId: string,
    @Body() body: { eventIds: string[] }
  ) {
    return await this.dates.attach(orgId, seriesId, body?.eventIds, userId);
  }

  @Post('preview')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Vista previa de recurrencia (no escribe nada)' })
  async preview(@CurrentUser('organizationId') orgId: string, @Body() body: PreviewInput) {
    return await this.series.previewSchedule(orgId, body);
  }
}
