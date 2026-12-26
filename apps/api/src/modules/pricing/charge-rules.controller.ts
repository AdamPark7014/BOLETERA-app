import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { EventStatementService, statementCsv } from '../../common/charges/event-statement.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard, type OrgScopedRequest } from '../auth/org-access.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  ChargeRulesAdminService,
  type ChargeRuleInput,
  type PreviewInput,
} from './charge-rules-admin.service';

type ScopedRequest = OrgScopedRequest & { user?: { role?: string; sub?: string; id?: string } };

function actorOf(req: ScopedRequest) {
  const organizationId = req.scopedOrganizationId ?? null;
  if (!organizationId && req.user?.role !== 'SUPER_ADMIN') {
    throw new BadRequestException('organizationId requerido');
  }
  return { userId: req.user?.sub || req.user?.id, role: req.user?.role, organizationId };
}

/**
 * Conceptos de cobro (docs/CONCEPTOS-DE-COBRO.md). Escriben ADMIN y SUPER_ADMIN (regla de Adam para precios,
 * 13-11-2026); promotor, gerente de recinto y Finanzas consultan.
 */
@ApiTags('Pricing')
@Controller('pricing')
@UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
@ApiBearerAuth()
export class ChargeRulesController {
  constructor(
    private readonly admin: ChargeRulesAdminService,
    private readonly statements: EventStatementService
  ) {}

  @Get('charge-rules')
  @Roles('PROMOTER', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'Conceptos de cobro: valor efectivo, de dónde sale y reglas guardadas' })
  list(@Request() req: ScopedRequest, @Query('eventId') eventId?: string) {
    return this.admin.list(actorOf(req), eventId || undefined);
  }

  @Post('charge-rules')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Nueva regla de cobro' })
  create(@Request() req: ScopedRequest, @Body() body: ChargeRuleInput) {
    return this.admin.create(body ?? {}, actorOf(req));
  }

  @Post('charge-rules/preview')
  @Roles('PROMOTER', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'Simula un boleto con el mismo cálculo del checkout' })
  preview(@Request() req: ScopedRequest, @Body() body: PreviewInput) {
    return this.admin.preview(body ?? {}, actorOf(req));
  }

  @Patch('charge-rules/:id')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Cambiar una regla (sube su versión)' })
  update(@Request() req: ScopedRequest, @Param('id') id: string, @Body() body: ChargeRuleInput) {
    return this.admin.update(id, body ?? {}, actorOf(req));
  }

  @Delete('charge-rules/:id')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Apagar una regla (no se borra)' })
  disable(@Request() req: ScopedRequest, @Param('id') id: string) {
    return this.admin.disable(id, actorOf(req));
  }

  @Get('events/:eventId/fiscal')
  @Roles('PROMOTER', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'IVA del boleto e impuesto municipal del evento' })
  fiscal(@Request() req: ScopedRequest, @Param('eventId') eventId: string) {
    return this.admin.eventFiscal(eventId, actorOf(req));
  }

  @Patch('events/:eventId/fiscal')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Marcar el boleto exento o gravado y la tasa municipal' })
  setFiscal(
    @Request() req: ScopedRequest,
    @Param('eventId') eventId: string,
    @Body() body: { ticketVatTreatment?: string; municipalTaxRate?: number | null }
  ) {
    return this.admin.setEventFiscal(eventId, body ?? {}, actorOf(req));
  }

  @Get('events/:eventId/statement')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({
    summary: 'Estado de cuenta del evento (vista del equipo, con cargos por concepto)',
  })
  async statement(
    @Request() req: ScopedRequest,
    @Param('eventId') eventId: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: { setHeader: (k: string, v: string) => void }
  ) {
    const actor = actorOf(req);
    const s = await this.statements.build(eventId, actor.organizationId);
    if (format === 'csv') {
      res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res?.setHeader('Content-Disposition', 'attachment; filename="estado-de-cuenta.csv"');
      return statementCsv(s);
    }
    return s;
  }
}
