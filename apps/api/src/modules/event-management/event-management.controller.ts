import { OrgAccessGuard } from '../auth/org-access.guard';
import {
  Controller,
  Post,
  Get,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  Query,
  Request,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import {
  EventManagementService,
  type SalePhaseInput,
  type SalePhasePatch,
} from './event-management.service';
import { EventPublishValidationService } from './event-publish-validation.service';
import { SaleWindowService } from './sale-window.service';
import { SalesChannel } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { BuyerTypesService } from './buyer-types.service';
import { ArtistsService } from './artists.service';

@ApiTags('Event Management')
@Controller('events/manage')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class EventManagementController {
  constructor(
    private eventService: EventManagementService,
    private saleWindow: SaleWindowService,
    private publishValidation: EventPublishValidationService,
    private buyerTypes: BuyerTypesService,
    private artists: ArtistsService
  ) {}

  // ==================== EVENT CREATION ====================

  @Post()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Create new event' })
  async createEvent(
    @CurrentUser('organizationId') orgId: string,
    @Body()
    data: {
      title: string;
      description: string;
      type: 'single' | 'series' | 'residency';
      startDate: Date;
      endDate?: Date;
      venueId: string;
      capacity: number;
      basePrice: number;
      /** Zona de precio del alta. Con precio, el servicio persiste la Offer. */
      zoneName?: string;
      /** Un precio por sección del plano (`zone` = su slug). */
      zones?: Array<{ zone: string; basePrice: number }>;
      imageUrl?: string;
      timezone?: string;
      /** Ventana de venta: el asistente ya la pedía, ahora sí llega y se guarda. */
      salesStartAt?: string;
      salesEndAt?: string;
    }
  ) {
    return await this.eventService.createEvent(orgId, data);
  }

  // ==================== SERIES MANAGEMENT ====================

  @Post('series')
  @Roles('PROMOTER', 'ADMIN')
  @ApiOperation({ summary: 'Create event series' })
  async createEventSeries(
    @CurrentUser('organizationId') orgId: string,
    @Body()
    data: {
      seriesName: string;
      description: string;
      venueId: string;
      occurrences: Array<{
        date: Date;
        title?: string;
        capacity?: number;
        basePrice?: number;
      }>;
      /** Regla del ScheduleBuilder; se guarda en EventSeries.recurrence. */
      recurrence?: unknown;
      /** Plantilla (aforo, precio…); se guarda en EventSeries.template. */
      template?: unknown;
    }
  ) {
    return await this.eventService.createEventSeries(orgId, data);
  }

  // ==================== RESIDENCY SETUP ====================

  @Post('residency')
  @Roles('PROMOTER', 'ADMIN')
  @ApiOperation({ summary: 'Create residency (recurring events)' })
  async createResidency(
    @CurrentUser('organizationId') orgId: string,
    @Body()
    data: {
      name: string;
      venueId: string;
      startDate: Date;
      frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly';
      occurrenceCount: number;
      capacity: number;
      basePrice: number;
      exceptions?: Date[];
    }
  ) {
    return await this.eventService.createResidency(orgId, data);
  }

  // ==================== PRICING CONFIGURATION ====================

  @Put(':eventId/offers/:offerId')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @UseGuards(EventOrgAccessGuard)
  @ApiOperation({ summary: 'Update offer price or name' })
  async updateOffer(
    @Param('eventId') eventId: string,
    @Param('offerId') offerId: string,
    @Body() data: { basePrice?: number; name?: string; isAvailable?: boolean }
  ) {
    return await this.eventService.updateOffer(eventId, offerId, data);
  }

  @Put(':eventId/pricing')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @UseGuards(EventOrgAccessGuard)
  @ApiOperation({ summary: 'Configure pricing rules' })
  async setPricingRules(
    @Param('eventId') eventId: string,
    @Body()
    data: {
      basePrice: number;
      dynamicPricingEnabled: boolean;
      surgeTiers?: Array<{ occupancy: number; multiplier: number }>;
      timeBasedRules?: Array<{ daysUntilEvent: number; multiplier: number }>;
      segmentPricing?: Record<string, number>;
      customZonePricing?: Record<string, number>;
    }
  ) {
    return await this.eventService.setPricingRules(eventId, data);
  }

  // ==================== CHANNEL ALLOCATION ====================

  @Put(':eventId/channels')
  @Roles('PROMOTER', 'ADMIN')
  @UseGuards(EventOrgAccessGuard)
  @ApiOperation({ summary: 'Allocate inventory across channels' })
  async allocateChannels(
    @Param('eventId') eventId: string,
    @Body()
    data: {
      web: { enabled: boolean; allocation: number; discount?: number };
      taquilla: { enabled: boolean; allocation: number; locations?: string[] };
      api: { enabled: boolean; allocation: number; partners?: string[] };
      phone?: { enabled: boolean; allocation: number };
    }
  ) {
    return await this.eventService.allocateChannels(eventId, data);
  }

  // ==================== CAMPAIGN MANAGEMENT ====================

  @Post(':eventId/campaigns')
  @Roles('PROMOTER', 'ADMIN')
  @UseGuards(EventOrgAccessGuard)
  @ApiOperation({ summary: 'Create campaign (presale, early bird, VIP)' })
  async createCampaign(
    @Param('eventId') eventId: string,
    @Body()
    data: {
      name: string;
      type: 'presale' | 'early_bird' | 'vip' | 'group' | 'loyalty';
      startDate: Date;
      endDate: Date;
      code?: string;
      allocation: number;
      discountType: 'percentage' | 'fixed';
      discountValue: number;
      quantityPerUser?: number;
      requiresApproval?: boolean;
    }
  ) {
    return await this.eventService.createCampaign(eventId, data);
  }

  // ==================== VENTANA DE VENTA (FASES) ====================

  @Get(':eventId/sale-phases')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Listar fases de venta del evento y la ventana vigente' })
  async listSalePhases(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.eventService.listSalePhases(eventId, orgId);
  }

  @Post(':eventId/sale-phases')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Crear fase de venta (preventa, socios, público, puerta)' })
  async createSalePhase(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Body() data: SalePhaseInput
  ) {
    return await this.eventService.createSalePhase(eventId, orgId, data);
  }

  @Put(':eventId/sale-phases/:phaseId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Editar fase de venta' })
  async updateSalePhase(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('phaseId') phaseId: string,
    @Body() data: SalePhasePatch
  ) {
    return await this.eventService.updateSalePhase(eventId, phaseId, orgId, data);
  }

  @Delete(':eventId/sale-phases/:phaseId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Eliminar fase de venta (se cancela si ya abrió)' })
  async removeSalePhase(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('phaseId') phaseId: string
  ) {
    return await this.eventService.removeSalePhase(eventId, phaseId, orgId);
  }

  // ==================== TIPOS DE COMPRADOR ====================

  @Get(':eventId/buyer-types')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Tipos de comprador del evento (Niño, INAPAM…) con lo vendido' })
  async listBuyerTypes(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.buyerTypes.list(eventId, orgId);
  }

  @Post(':eventId/buyer-types')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Crear tipo de comprador con descuento por zona' })
  async createBuyerType(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('eventId') eventId: string,
    @Body() body: Record<string, unknown>
  ) {
    return await this.buyerTypes.create(eventId, orgId, body, actorId);
  }

  @Patch(':eventId/buyer-types/:typeId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Editar tipo de comprador' })
  async updateBuyerType(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('eventId') eventId: string,
    @Param('typeId') typeId: string,
    @Body() body: Record<string, unknown>
  ) {
    return await this.buyerTypes.update(eventId, typeId, orgId, body, actorId);
  }

  @Delete(':eventId/buyer-types/:typeId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Borrar tipo de comprador (lo vendido conserva nombre y precio)' })
  async removeBuyerType(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('eventId') eventId: string,
    @Param('typeId') typeId: string
  ) {
    return await this.buyerTypes.remove(eventId, typeId, orgId, actorId);
  }

  // ==================== ARTISTAS DEL EVENTO ====================

  @Put(':eventId/artists')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Fijar quién se presenta en el evento (estelar y abridores, en orden)' })
  async setEventArtists(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('eventId') eventId: string,
    @Body() body: { artists?: { artistId: string; role?: string }[] }
  ) {
    return await this.artists.setEventArtists(eventId, orgId, body?.artists ?? [], actorId);
  }

  @Get(':eventId/artists')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Artistas del evento' })
  async listEventArtists(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.artists.eventArtists(eventId, orgId);
  }

  /**
   * Consulta de solo lectura de la ventana de venta. Los módulos del backend
   * deben usar `SaleWindowService`; esto es para que el panel y la taquilla
   * puedan preguntar antes de dejar iniciar una compra.
   */
  @Get(':eventId/sale-window')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER', 'CUSTOMER')
  @ApiOperation({ summary: '¿Se puede comprar ahora? (fase vigente, próxima apertura)' })
  async getSaleWindow(
    @Param('eventId') eventId: string,
    @Query('channel') channel?: string,
    @Query('code') code?: string
  ) {
    const normalized = channel?.toUpperCase();
    return await this.saleWindow.checkSaleWindow(eventId, {
      // Un canal desconocido no se fuerza: se ignora y se evalúan todas las fases.
      channel: normalized && normalized in SalesChannel ? (normalized as SalesChannel) : undefined,
      code,
    });
  }

  // ==================== CALENDAR VIEW ====================

  @Get('calendar/:month/:year')
  @Roles('PROMOTER', 'ADMIN')
  @UseGuards(OrgAccessGuard)
  @ApiOperation({ summary: 'Get event calendar for month' })
  async getEventCalendar(
    @Request() req: { scopedOrganizationId?: string | null },
    @CurrentUser('organizationId') orgId: string,
    @Param('month') month: number,
    @Param('year') year: number
  ) {
    // SUPER_ADMIN elige con ?organizationId= (20-12-2026); los demás, la suya.
    return await this.eventService.getEventCalendar(req.scopedOrganizationId ?? orgId, month, year);
  }

  // ==================== BULK OPERATIONS ====================

  @Put('bulk/pricing')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Bulk update pricing for multiple events' })
  async bulkUpdatePricing(
    @CurrentUser('organizationId') orgId: string,
    @Body() data: { eventIds: string[]; priceMultiplier: number }
  ) {
    return await this.eventService.bulkUpdatePricing(data.eventIds, data.priceMultiplier, orgId);
  }

  // ==================== ADVANCED SEARCH ====================

  @Get('search')
  @Roles('PROMOTER', 'ADMIN')
  @ApiOperation({ summary: 'Advanced event search with filters' })
  async searchEvents(@CurrentUser('organizationId') orgId: string, @Query() filters: any) {
    return await this.eventService.searchEvents(orgId, filters);
  }

  @Patch(':eventId/hold-expiration')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Minutos del apartado. El próximo expiresAt los usa.' })
  async updateAnnouncedHold(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('eventId') eventId: string,
    @Body() body: { minutes?: number }
  ) {
    return await this.eventService.updateAnnouncedHold(
      orgId,
      eventId,
      Number(body?.minutes),
      userId
    );
  }

  @Patch(':eventId')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Editar evento por sección (datos, horarios, políticas)' })
  async updateEvent(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') userId: string,
    @Param('eventId') eventId: string,
    @Body()
    data: {
      title?: string;
      description?: string | null;
      imageUrl?: string | null;
      bannerImageUrl?: string | null;
      startDate?: string;
      endDate?: string | null;
      doorsAt?: string | null;
      venueId?: string;
      /** Zona de la hora del evento (IANA). */
      timezone?: string;
      category?: string;
      rating?: string | null;
      salesStartAt?: string | null;
      salesEndAt?: string | null;
      totalCapacity?: number;
      allowResale?: boolean;
      transferAllowed?: boolean;
      refundable?: boolean;
      policies?: {
        resaleMaxPercent?: number | null;
        resaleDeadline?: string | null;
        refundDeadline?: string | null;
        transferDeadline?: string | null;
        /** Edad mínima para entrar (0–99); vacío = todas las edades. */
        minAge?: number | string | null;
        /** Edad desde la que se paga boleto (0–99); vacío = no publicar. */
        ticketFromAge?: number | string | null;
        /** Condiciones de reembolso que lee el comprador; vacío las quita. */
        refundTerms?: string | null;
      };
      capacityExplanation?: string | null;
    }
  ) {
    return await this.eventService.updateEvent(orgId, eventId, data, userId);
  }

  @Post(':eventId/duplicate')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Duplicar evento a borrador con fecha nueva' })
  async duplicateEvent(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Body() data: { startDate: string; title?: string; doorsAt?: string | null }
  ) {
    return await this.eventService.duplicateEvent(orgId, eventId, data);
  }

  @Post(':eventId/sync-capacity')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Igualar cupo del evento a los lugares del mapa (butacas y de pie)' })
  async syncCapacity(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.eventService.syncCapacityFromMap(orgId, eventId);
  }
  @Put(':eventId/media')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Actualizar imágenes del evento (póster y banner)' })
  async updateEventMedia(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string,
    @Body() data: { imageUrl?: string; bannerImageUrl?: string }
  ) {
    return await this.eventService.updateEventMedia(orgId, eventId, data);
  }

  @Get(':eventId/publish-validation')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Pre-publish checklist (blockers vs warnings)' })
  async getPublishValidation(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.publishValidation.validateEventForPublish(eventId, orgId);
  }

  @Get(':eventId/hub')
  @Roles('PROMOTER', 'ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Event command hub (inventory, channels, config)' })
  async getEventHub(
    @CurrentUser('organizationId') orgId: string,
    @Param('eventId') eventId: string
  ) {
    return await this.eventService.getEventHub(eventId, orgId);
  }
}
