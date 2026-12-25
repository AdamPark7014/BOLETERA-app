import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  EventPricesService,
  type EventPricesInput,
  type PreviewQuery,
} from './event-prices.service';

/** Precios de un evento por zona y forma de pago. Cambiarlos es solo de administración (decisión de Adam). */
@ApiTags('Event Management')
@Controller('events/manage/:eventId/prices')
@UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
@ApiBearerAuth()
export class EventPricesController {
  constructor(private prices: EventPricesService) {}

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER', 'PROMOTER')
  @ApiOperation({ summary: 'Precios por zona y forma de pago' })
  read(@Param('eventId') eventId: string) {
    return this.prices.read(eventId);
  }

  @Get('preview')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER', 'PROMOTER')
  @ApiOperation({ summary: 'Lo que paga el comprador con estos precios, sin guardar' })
  preview(@Param('eventId') eventId: string, @Query() query: PreviewQuery) {
    return this.prices.preview(eventId, query);
  }

  @Put()
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Guardar precios por zona y forma de pago' })
  save(
    @Param('eventId') eventId: string,
    @Body() body: EventPricesInput,
    @CurrentUser() user: { sub?: string; id?: string }
  ) {
    return this.prices.save(eventId, body, user?.sub || user?.id);
  }
}
