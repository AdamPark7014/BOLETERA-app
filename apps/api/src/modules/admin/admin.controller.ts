import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  Res,
  UseGuards,
  Headers,
} from '@nestjs/common';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionKey } from '@boletera/shared';
import { OrderStatus, SalesChannel } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import { ResaleSellerPayoutService } from '../resale/resale-seller-payout.service';
import { AdminService, type VenueWrite } from './admin.service';
import { maskClabe } from '../orders/clabe';
import { motivoObligatorio } from '../../common/motivo';

/**
 * Organización de la petición (20-12-2026): la que resolvió OrgAccessGuard. SUPER_ADMIN puede
 * elegir con `?organizationId=`; los demás siempre caen en la suya (el guard rechaza otra).
 */
function scopeOf(req: {
  user?: { organizationId?: string | null };
  scopedOrganizationId?: string | null;
}): string {
  // SUPER_ADMIN sin organización y sin ?organizationId= sigue como antes (sin filtro).
  return (req.scopedOrganizationId ?? req.user?.organizationId ?? undefined) as string;
}

/** Roles que liquidan reembolsos SPEI y necesitan la CLABE completa. */
const CLABE_FULL_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'FINANCE']);

@ApiTags('Admin')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OrgAccessGuard)
@ApiBearerAuth()
export class AdminController {
  constructor(
    private admin: AdminService,
    private reconciliation: ReconciliationService,
    private resaleSellerPayouts: ResaleSellerPayoutService
  ) {}

  @Get('dashboard')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  dashboard(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.dashboard(scopeOf(req));
  }

  @Get('platform/overview')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  platformOverview(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.platformOverview(scopeOf(req));
  }

  /**
   * Lista de órdenes con filtros (la app móvil y el buscador de soporte). Sin parámetros responde
   * lo mismo que antes: las 50 más recientes. `status` y `channel` deben ser valores del enum.
   */
  // El gerente de recinto no ve órdenes ni datos de compradores (Adam, 25-12-2026): tampoco en las dos rutas de abajo.
  @Get('orders')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  orders(
    @Request() req: { user: { organizationId?: string } },
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('channel') channel?: string,
    @Query('eventId') eventId?: string,
    @Query('offerId') offerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string
  ) {
    if (status && !(status in OrderStatus)) {
      throw new BadRequestException('status inválido');
    }
    if (channel && !(channel in SalesChannel)) {
      throw new BadRequestException('channel inválido');
    }
    const parsedLimit = limit ? Number.parseInt(limit, 10) : undefined;
    return this.admin.listOrders(scopeOf(req), {
      search,
      status: status as OrderStatus | undefined,
      channel: channel as SalesChannel | undefined,
      eventId,
      offerId,
      from,
      to,
      cursor,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });
  }

  /** Antes que `orders/:id`: «Por devolver $X» con su antigüedad. */
  @Get('orders/por-devolver')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  porDevolver(
    @Request() req: { user: { organizationId?: string }; scopedOrganizationId?: string | null }
  ) {
    return this.admin.porDevolver(scopeOf(req));
  }

  /** Reventa, abonos y membresías cobrados que no se pudieron entregar. */
  @Get('cobros-por-devolver')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  cobrosExternos(
    @Request() req: { user: { organizationId?: string }; scopedOrganizationId?: string | null }
  ) {
    return this.admin.cobrosExternos(scopeOf(req));
  }

  /** Se marca cuando la persona ya devolvió el dinero en el portal del banco; aquí no se mueve dinero. */
  @Post('cobros-por-devolver/:tipo/:id/devuelto')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  @RequirePermissions(PermissionKey.ORDERS_REFUND)
  cobroExternoDevuelto(
    @Request() req: { user: { organizationId?: string; email?: string; sub?: string } },
    @Param('tipo') tipo: string,
    @Param('id') id: string,
    @Body() body: { reference?: string }
  ) {
    return this.admin.cerrarCobroExterno(scopeOf(req), {
      tipo,
      id,
      referencia: typeof body?.reference === 'string' ? body.reference : undefined,
      por: req.user.email || req.user.sub || 'staff',
      userId: req.user.sub,
    });
  }

  @Get('orders/:id')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  async orderDetail(
    @Request()
    req: { user: { organizationId?: string; role?: string; email?: string; sub?: string } },
    @Param('id') id: string
  ) {
    const raw = await this.admin.getOrderDetail(
      scopeOf(req),
      id,
      req.user.email || req.user.sub || 'staff'
    );
    // FINANCE entra para reembolsar (20-12-2026), no para la puerta: sin el código de cada
    // boleto (con él se arma un QR válido) ni la respuesta cruda de la pasarela.
    const order =
      req.user.role === 'FINANCE'
        ? {
            ...raw,
            payment: raw.payment ? { ...raw.payment, metadata: null } : raw.payment,
            items: raw.items.map((item) => ({
              ...item,
              tickets: item.tickets.map((ticket) => ({ ...ticket, code: null })),
            })),
          }
        : raw;
    // La CLABE completa solo para quien paga el reembolso; el resto ve los últimos 4.
    if (CLABE_FULL_ROLES.has(req.user.role ?? '')) return order;
    return {
      ...order,
      refunds: order.refunds.map((refund) => ({
        ...refund,
        payoutClabe: maskClabe(refund.payoutClabe),
      })),
    };
  }

  @Post('orders/:id/refund')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'TAQUILLA_SUPERVISOR', 'FINANCE')
  @RequirePermissions(PermissionKey.ORDERS_REFUND)
  refundOrder(
    @Request() req: { user: { organizationId?: string; email?: string; sub?: string } },
    @Param('id') id: string,
    @Body() body: { reason?: string; amount?: number; notes?: string },
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    return this.admin.requestRefund(scopeOf(req), id, {
      ...body,
      requestedBy: req.user.email || req.user.sub || 'staff',
      idempotencyKey,
    });
  }

  @Post('orders/:id/duplicate-charges')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'TAQUILLA_SUPERVISOR', 'FINANCE')
  @RequirePermissions(PermissionKey.ORDERS_REFUND)
  duplicateCharge(
    @Request()
    req: { user: { organizationId?: string; email?: string; sub?: string; role?: string } },
    @Param('id') id: string,
    @Body() body: { externalId?: string; paso?: string; reference?: string }
  ) {
    const paso = (['autorizar', 'devuelto', 'mismo'] as const).find((p) => p === body.paso);
    if (!paso) throw new BadRequestException('paso debe ser autorizar, devuelto o mismo');
    return this.admin.resolveDuplicateCharge(scopeOf(req), id, {
      externalId: String(body.externalId ?? ''),
      paso,
      reference: typeof body.reference === 'string' ? body.reference.trim() : undefined,
      processedBy: req.user.email || req.user.sub || 'staff',
      userId: req.user.sub,
      esAdministrador: req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN',
    });
  }

  @Post('orders/:id/resend-email')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  resendEmail(@Request() req: { user: { organizationId?: string } }, @Param('id') id: string) {
    return this.admin.resendOrderEmail(scopeOf(req), id);
  }

  @Post('orders/:id/cancel')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'TAQUILLA_SUPERVISOR')
  cancelOrder(
    @Request() req: { user: { organizationId?: string; sub?: string; role?: string } },
    @Param('id') id: string,
    @Body() body: { reason?: string }
  ) {
    // Cancelar suelta los lugares apartados de la orden: como todo soltar del personal, deja dicho por qué.
    const reason = motivoObligatorio(String(body?.reason ?? '').slice(0, 300));
    return this.admin.cancelOrderForOrg(scopeOf(req), id, reason, req.user.sub, req.user.role);
  }

  /** Finanzas las lee; pasarlas a proceso y completarlas sigue siendo del administrador (Adam, 25-12-2026). */
  @Get('payouts')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  payouts(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listPayouts(scopeOf(req));
  }

  @Post('payouts/:payoutId/process')
  @Roles('ADMIN', 'SUPER_ADMIN')
  processPayout(
    @Request() req: { user: { organizationId?: string } },
    @Param('payoutId') payoutId: string,
    @Body() body: { referenceId?: string }
  ) {
    return this.admin.markPayoutProcessing(scopeOf(req), payoutId, body.referenceId);
  }

  @Post('payouts/:payoutId/complete')
  @Roles('ADMIN', 'SUPER_ADMIN')
  completePayout(
    @Request() req: { user: { organizationId?: string } },
    @Param('payoutId') payoutId: string,
    @Body() body: { referenceId: string }
  ) {
    return this.admin.markPayoutCompleted(scopeOf(req), payoutId, body.referenceId);
  }

  @Get('events')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  events(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listEvents(scopeOf(req));
  }

  @Get('venues')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  venues(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listVenues(scopeOf(req));
  }

  @Post('venues')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  createVenue(
    @Request() req: { user: { organizationId?: string; sub?: string } },
    @Body() body: VenueWrite
  ) {
    return this.admin.createVenue(scopeOf(req), body ?? {}, req.user.sub);
  }

  @Patch('venues/:id')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  updateVenue(
    @Request() req: { user: { organizationId?: string; sub?: string } },
    @Param('id') id: string,
    @Body() body: VenueWrite
  ) {
    return this.admin.updateVenue(scopeOf(req), id, body, req.user.sub);
  }

  @Get('branding')
  @Roles('ADMIN', 'SUPER_ADMIN')
  getBranding(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.getTheme(scopeOf(req));
  }

  @Post('branding')
  @Roles('ADMIN', 'SUPER_ADMIN')
  branding(
    @Request() req: { user: { organizationId?: string } },
    @Body() body: { primaryColor?: string; logoUrl?: string; subdomain?: string }
  ) {
    return this.admin.updateTheme(scopeOf(req), body);
  }

  @Get('site-content')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  getSiteContent(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.getSiteContent(scopeOf(req));
  }

  @Post('site-content')
  @Roles('ADMIN', 'SUPER_ADMIN')
  updateSiteContent(
    @Request() req: { user: { organizationId?: string } },
    @Body() body: { siteContent: unknown }
  ) {
    return this.admin.updateSiteContent(scopeOf(req), body.siteContent);
  }

  /** Totales por canal, sin compradores: también para Finanzas y el gerente de recinto (Adam, 25-12-2026). */
  @Get('reports/sales')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE', 'VENUE_MANAGER')
  sales(
    @Request() req: { user: { organizationId?: string } },
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.admin.salesReport(scopeOf(req), from, to);
  }

  /** El mismo total de `reports/sales`, repartido por evento, recinto y forma de pago. Sin compradores. */
  @Get('reports/sales-breakdown')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Venta del periodo por evento, recinto y forma de pago' })
  salesBreakdown(
    @Request() req: { user: { organizationId?: string } },
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.admin.salesBreakdown(scopeOf(req), from, to);
  }

  /**
   * Venta por día de México (barras de Reportes). Mismos roles y misma organización que `reports/sales`: la suma de
   * los días es ese total. `?days=7|30|90` (30 por omisión) o `?from=&to=` como en `reports/sales` (máximo 92 días).
   */
  @Get('reports/sales-daily')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Venta por día (hora de México): neto y órdenes, con días en cero' })
  salesDaily(
    @Request() req: { user: { organizationId?: string } },
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.admin.salesByDay(scopeOf(req), { days, from, to });
  }

  @Post('venues/suggest-layout')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  suggestLayout(@Body() body: { venueId: string; planDescription: string }) {
    return this.admin.suggestLayoutFromPlan(body.venueId, body.planDescription);
  }

  @Get('reconciliation')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Operational health checks scoped to organization' })
  reconciliationHealth(@Request() req: { user: { organizationId?: string } }) {
    return this.reconciliation.runHealthChecks({
      organizationId: scopeOf(req),
    });
  }

  @Get('resale/seller-payouts')
  @Roles('ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'Pagos a vendedores de reventa' })
  listResaleSellerPayouts(
    @Request() req: { user: { organizationId?: string } },
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.resaleSellerPayouts.list(scopeOf(req), { status, from, to });
  }

  @Post('resale/seller-payouts/:id/paid')
  @Roles('ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'Marcar pago a vendedor de reventa como depositado' })
  markResaleSellerPaid(
    @Request() req: { user: { organizationId?: string; sub?: string; id?: string; role?: string } },
    @Param('id') id: string,
    @Body() body: { reference: string; paidAt?: string }
  ) {
    return this.resaleSellerPayouts.markPaid(
      scopeOf(req),
      id,
      { id: req.user.sub || req.user.id || 'unknown', role: req.user.role },
      body ?? { reference: '' }
    );
  }

  @Get('resale/seller-payouts.csv')
  @Roles('ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'CSV de pagos a vendedores de reventa' })
  async exportResaleSellerPayouts(
    @Request() req: { user: { organizationId?: string } },
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Res({ passthrough: true }) res?: { setHeader: (k: string, v: string) => void }
  ) {
    const csv = await this.resaleSellerPayouts.exportCsv(scopeOf(req), {
      status,
      from,
      to,
    });
    res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res?.setHeader('Content-Disposition', 'attachment; filename="reventa-pagos.csv"');
    return csv;
  }
}
