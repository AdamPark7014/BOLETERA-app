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
} from '@nestjs/common';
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

/** Roles que liquidan reembolsos SPEI y necesitan la CLABE completa. */
const CLABE_FULL_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'FINANCE']);

@ApiTags('Admin')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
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
    return this.admin.dashboard(req.user.organizationId!);
  }

  @Get('platform/overview')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  platformOverview(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.platformOverview(req.user.organizationId!);
  }

  /**
   * Lista de órdenes con filtros (la app móvil y el buscador de soporte). Sin parámetros responde
   * lo mismo que antes: las 50 más recientes. `status` y `channel` deben ser valores del enum.
   */
  @Get('orders')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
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
    return this.admin.listOrders(req.user.organizationId!, {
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

  @Get('orders/:id')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  async orderDetail(
    @Request() req: { user: { organizationId?: string; role?: string } },
    @Param('id') id: string
  ) {
    const order = await this.admin.getOrder(req.user.organizationId!, id);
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
    @Body() body: { reason?: string; amount?: number; notes?: string }
  ) {
    return this.admin.requestRefund(req.user.organizationId!, id, {
      ...body,
      requestedBy: req.user.email || req.user.sub || 'staff',
    });
  }

  @Post('orders/:id/resend-email')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  resendEmail(@Request() req: { user: { organizationId?: string } }, @Param('id') id: string) {
    return this.admin.resendOrderEmail(req.user.organizationId!, id);
  }

  @Post('orders/:id/cancel')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'TAQUILLA_SUPERVISOR')
  cancelOrder(
    @Request() req: { user: { organizationId?: string; sub?: string } },
    @Param('id') id: string,
    @Body() body: { reason?: string }
  ) {
    return this.admin.cancelOrderForOrg(
      req.user.organizationId!,
      id,
      String(body?.reason || 'Admin cancel').slice(0, 300),
      req.user.sub
    );
  }

  @Get('payouts')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  payouts(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listPayouts(req.user.organizationId!);
  }

  @Post('payouts/:payoutId/process')
  @Roles('ADMIN', 'SUPER_ADMIN')
  processPayout(
    @Request() req: { user: { organizationId?: string } },
    @Param('payoutId') payoutId: string,
    @Body() body: { referenceId?: string }
  ) {
    return this.admin.markPayoutProcessing(req.user.organizationId!, payoutId, body.referenceId);
  }

  @Post('payouts/:payoutId/complete')
  @Roles('ADMIN', 'SUPER_ADMIN')
  completePayout(
    @Request() req: { user: { organizationId?: string } },
    @Param('payoutId') payoutId: string,
    @Body() body: { referenceId: string }
  ) {
    return this.admin.markPayoutCompleted(req.user.organizationId!, payoutId, body.referenceId);
  }

  @Get('events')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  events(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listEvents(req.user.organizationId!);
  }

  @Get('venues')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  venues(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.listVenues(req.user.organizationId!);
  }

  @Post('venues')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  createVenue(
    @Request() req: { user: { organizationId?: string; sub?: string } },
    @Body() body: VenueWrite
  ) {
    return this.admin.createVenue(req.user.organizationId!, body ?? {}, req.user.sub);
  }

  @Patch('venues/:id')
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  updateVenue(
    @Request() req: { user: { organizationId?: string; sub?: string } },
    @Param('id') id: string,
    @Body() body: VenueWrite
  ) {
    return this.admin.updateVenue(req.user.organizationId!, id, body, req.user.sub);
  }

  @Get('branding')
  @Roles('ADMIN', 'SUPER_ADMIN')
  getBranding(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.getTheme(req.user.organizationId!);
  }

  @Post('branding')
  @Roles('ADMIN', 'SUPER_ADMIN')
  branding(
    @Request() req: { user: { organizationId?: string } },
    @Body() body: { primaryColor?: string; logoUrl?: string; subdomain?: string }
  ) {
    return this.admin.updateTheme(req.user.organizationId!, body);
  }

  @Get('site-content')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  getSiteContent(@Request() req: { user: { organizationId?: string } }) {
    return this.admin.getSiteContent(req.user.organizationId!);
  }

  @Post('site-content')
  @Roles('ADMIN', 'SUPER_ADMIN')
  updateSiteContent(
    @Request() req: { user: { organizationId?: string } },
    @Body() body: { siteContent: unknown }
  ) {
    return this.admin.updateSiteContent(req.user.organizationId!, body.siteContent);
  }

  @Get('reports/sales')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  sales(
    @Request() req: { user: { organizationId?: string } },
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.admin.salesReport(req.user.organizationId!, from, to);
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
      organizationId: req.user.organizationId,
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
    return this.resaleSellerPayouts.list(req.user.organizationId!, { status, from, to });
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
      req.user.organizationId!,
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
    const csv = await this.resaleSellerPayouts.exportCsv(req.user.organizationId!, {
      status,
      from,
      to,
    });
    res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res?.setHeader('Content-Disposition', 'attachment; filename="reventa-pagos.csv"');
    return csv;
  }
}
