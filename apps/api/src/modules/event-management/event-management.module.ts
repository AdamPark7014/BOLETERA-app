import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EventArtModule } from '../event-art/event-art.module';
import { EventPublishValidationModule } from './event-publish-validation.module';
import { EventManagementService } from './event-management.service';
import { EventManagementController } from './event-management.controller';
import { EventSeriesController } from './event-series.controller';
import { EventSeriesService } from './event-series.service';
import { EventDatesService } from './event-dates.service';
import { SaleWindowService } from './sale-window.service';
import { SalePhaseQuotaService } from './sale-phase-quota.service';
import { ProfecoDisclosureService } from './profeco-disclosure.service';
import {
  ProfecoDisclosureAdminController,
  ProfecoDisclosurePublicController,
} from './profeco-disclosure.controller';
import { BuyerTypesService } from './buyer-types.service';
import { ArtistsService } from './artists.service';
import { ArtistsController } from './artists.controller';
import { EventPricesController } from './event-prices.controller';
import { EventPricesService } from './event-prices.service';

@Module({
  // `RedisService` llega por `CommonModule`, que es @Global.
  imports: [PrismaModule, EventPublishValidationModule, EventArtModule],
  controllers: [
    EventManagementController,
    // Series y vista previa de recurrencia del panel (events/schedule/*).
    EventSeriesController,
    // El publico va SIN guardas: una transparencia que exige credenciales no lo es.
    ProfecoDisclosurePublicController,
    ProfecoDisclosureAdminController,
    ArtistsController,
    EventPricesController,
  ],
  providers: [
    EventManagementService,
    EventSeriesService,
    EventDatesService,
    SaleWindowService,
    SalePhaseQuotaService,
    ProfecoDisclosureService,
    BuyerTypesService,
    ArtistsService,
    EventPricesService,
  ],
  // `SaleWindowService` se exporta a propósito: inventory y orders deben
  // importar este módulo y preguntar antes de vender. El cupo de fase se aparta
  // por su `assertSaleWindowOpenAndReserve`, así que no hace falta exportar
  // `SalePhaseQuotaService` fuera del módulo.
  exports: [
    EventManagementService,
    EventDatesService,
    SaleWindowService,
    ProfecoDisclosureService,
    EventPublishValidationModule,
  ],
})
export class EventManagementModule {}
