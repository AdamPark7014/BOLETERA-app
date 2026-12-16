import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { EventAiService, type CreateFromDraftInput } from './event-ai.service';
import type { EventDraftRequest } from './event-draft.types';

/**
 * «Crear evento con IA»: el promotor pega el cartel o una línea de texto y
 * recibe el evento completo en borrador para revisar. El borrador no se guarda
 * hasta `POST events/ai/create`, que deja el evento en DRAFT (nunca a la venta).
 */
@ApiTags('Event AI')
@Controller('events/ai')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class EventAiController {
  constructor(private readonly service: EventAiService) {}

  @Post('draft')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Leer cartel o texto y devolver el borrador del evento (no guarda)' })
  draft(@CurrentUser('organizationId') orgId: string, @Body() body: EventDraftRequest) {
    return this.service.draft(orgId, body ?? {});
  }

  @Post('create')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Crear el evento en borrador con todas sus zonas' })
  create(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Body() body: CreateFromDraftInput
  ) {
    return this.service.create(orgId, actorId, body ?? {});
  }
}
