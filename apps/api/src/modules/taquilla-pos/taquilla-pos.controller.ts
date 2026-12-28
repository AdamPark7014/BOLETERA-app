import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
  Patch,
  HttpCode,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { TaquillaPosService } from './taquilla-pos.service';
import { BLIND_COUNT_ADMIN_ROLES, redactBlindSummary } from './pos-org-settings';
import type {
  AttendPendingDto,
  CashDropDto,
  CloseOpenSessionDto,
  CreateHoldDto,
  EndSessionDto,
  ExchangeDto,
  HandoffDto,
  InitTerminalDto,
  ManagerPinDto,
  ProcessPaymentDto,
  QuickCheckoutDto,
  ReleaseHoldsDto,
  StartSessionDto,
  SyncOfflineDto,
  ResolvePendingDto,
  VerifyPinDto,
  SaleReviewDto,
  VoidOrderDto,
  WillcallFulfillDto,
  WillcallLookupDto,
} from './taquilla-pos.dto';

type JwtUser = { sub: string; role?: string; organizationId?: string | null };

/**
 * Organización con la que se acotan búsquedas de boletos y will-call. Sale del
 * JWT, nunca del cuerpo: antes `willcall/lookup` tomaba `organizationId` del
 * body y, si se omitía, buscaba por nombre/correo en TODAS las organizaciones.
 * SUPER_ADMIN puede pedir otra org explícita (o ninguna). Sin org → 403.
 */
export function posOrgScope(user: JwtUser | undefined, requested?: string): string | undefined {
  if (user?.role === 'SUPER_ADMIN') return requested || user.organizationId || undefined;
  if (!user?.organizationId) {
    throw new ForbiddenException('Usuario sin organización asignada');
  }
  return user.organizationId;
}

/** Roles de la puerta: el escáner solo lista funciones y escanea. */
export const GATE_ROLES = [
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'PROMOTER',
  'ADMIN',
  'SUPER_ADMIN',
  'SCANNER',
] as const;

/** Buscar y entregar órdenes enseña nombre y correo del comprador: el gerente de recinto no los ve (Adam, 25-12-2026). */
export const PICKUP_ROLES = [
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'PROMOTER',
  'ADMIN',
  'SUPER_ADMIN',
] as const;

/** Quien vende: el turno usado debe ser suyo. SUPER_ADMIN puede operar cualquiera. */
export function actorOf(user: JwtUser): string | undefined {
  return user?.role === 'SUPER_ADMIN' ? undefined : user?.sub;
}

/** El gerente de recinto no ve compradores: comparte y corrige solo las ventas que él cobró (Adam, 25-12-2026). */
function soloSusVentas(user: JwtUser): string | undefined {
  return user.role === 'VENUE_MANAGER' ? user.sub : undefined;
}

@ApiTags('Taquilla / POS')
@ApiBearerAuth()
@Controller('taquilla')
@UseGuards(JwtAuthGuard, RolesGuard)
// SCANNER no va en la clase: con él aquí abría turno, veía cortes y podía
// cobrar. Solo lee las funciones y escanea (métodos marcados abajo).
// TAQUILLA_ADMIN (20-12-2026): mismo rango que el supervisor (team-role); las apps le enseñan Taquilla.
@Roles(
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'PROMOTER',
  'ADMIN',
  'SUPER_ADMIN'
)
export class TaquillaPosController {
  constructor(private posService: TaquillaPosService) {}

  @Post('terminal/init')
  @ApiOperation({ summary: 'Initialize POS terminal' })
  async initTerminal(@Request() req: { user: JwtUser }, @Body() data: InitTerminalDto) {
    const organizationId = posOrgScope(req.user, data.organizationId);
    if (!organizationId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.initializeTerminal({ ...data, organizationId });
  }

  @Post('session/start')
  @ApiOperation({ summary: 'Start cashier session with opening cash float' })
  async startSession(@Request() req: { user: JwtUser }, @Body() data: StartSessionDto) {
    // El turno es del cajero autenticado; el body no puede suplantar a otro.
    const cashierId =
      req.user.role === 'SUPER_ADMIN' && data.cashierId ? data.cashierId : req.user.sub;
    await this.posService.assertTerminalInOrg(data.terminalId, posOrgScope(req.user));
    return await this.posService.startCashierSession(
      data.terminalId,
      cashierId,
      data.openingCash ?? 0
    );
  }

  @Post('holds')
  @ApiOperation({ summary: 'Create taquilla holds (seats or GA) with short TTL' })
  async createHold(@Request() req: { user: JwtUser }, @Body() data: CreateHoldDto) {
    return await this.posService.createPosHold({
      ...data,
      cashierId: req.user.sub,
      organizationId: posOrgScope(req.user),
    });
  }

  @Post('holds/release')
  @ApiOperation({ summary: 'Release active holds' })
  async releaseHolds(@Request() req: { user: JwtUser }, @Body() data: ReleaseHoldsDto) {
    return await this.posService.releaseHolds(
      data.holdIds,
      posOrgScope(req.user),
      { userId: req.user.sub, role: req.user.role },
      data.reason
    );
  }

  @Get('events')
  @Roles(...GATE_ROLES)
  @ApiOperation({ summary: 'Events on sale at this box office (JWT organization)' })
  async events(@Request() req: { user: JwtUser }) {
    return await this.posService.listPosEvents(posOrgScope(req.user));
  }

  @Post('checkout')
  @ApiOperation({ summary: 'Checkout at box office (GA or reserved seats)' })
  async quickCheckout(@Request() req: { user: JwtUser }, @Body() data: QuickCheckoutDto) {
    return await this.posService.quickCheckout(
      data.terminalId,
      data.sessionId,
      data.checkoutData,
      posOrgScope(req.user),
      { actorId: actorOf(req.user) }
    );
  }

  @Post('terminal/init-org')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles(
    'TAQUILLA',
    'TAQUILLA_SUPERVISOR',
    'TAQUILLA_ADMIN',
    'PROMOTER',
    'ADMIN',
    'SUPER_ADMIN',
    'VENUE_MANAGER'
  )
  @ApiOperation({ summary: 'Initialize POS terminal for organization' })
  async initTerminalOrg(
    @Body()
    data: {
      organizationId: string;
      locationName: string;
      terminalName: string;
      hardwareConfig?: Record<string, string>;
    }
  ) {
    return await this.posService.initializeTerminal(data);
  }

  @Post('payment')
  @ApiOperation({ summary: 'Legacy payment stub — prefer checkout', deprecated: true })
  async processPayment(@Request() req: { user: JwtUser }, @Body() data: ProcessPaymentDto) {
    await this.posService.assertOrderInOrg(data.orderId, posOrgScope(req.user));
    return await this.posService.processPayment(data.orderId, data.paymentData);
  }

  /**
   * Enlace nuevo de la orden para mandarla por WhatsApp o correo (`{ shareUrl }`). El enlace
   * abre la compra; para ver el QR sigue pidiendo el código de 6 dígitos del correo.
   */
  @Post('orders/:orderId/share-link')
  @ApiOperation({ summary: 'Mint a shareable order link' })
  async shareLink(@Request() req: { user: JwtUser }, @Param('orderId') orderId: string) {
    return await this.posService.shareLink(
      orderId,
      posOrgScope(req.user),
      actorOf(req.user),
      soloSusVentas(req.user)
    );
  }

  /** «Enviar por correo»: reenvía los boletos al correo guardado de la venta (`{ orderId, sentTo }`, correo enmascarado). */
  @Post('orders/:orderId/send-tickets')
  @HttpCode(200)
  @ApiOperation({ summary: 'Email the tickets of a paid box office sale to its buyer' })
  async sendTickets(@Request() req: { user: JwtUser }, @Param('orderId') orderId: string) {
    return await this.posService.sendTickets(
      orderId,
      posOrgScope(req.user),
      actorOf(req.user),
      soloSusVentas(req.user)
    );
  }

  /** Pone o corrige el correo del comprador de una venta ya cobrada (misma organización, auditado). */
  @Patch('orders/:orderId/buyer')
  @ApiOperation({ summary: 'Set or fix the buyer email of a paid box office sale' })
  async updateBuyer(
    @Request() req: { user: JwtUser },
    @Param('orderId') orderId: string,
    @Body() body: { email?: string; name?: string; phone?: string }
  ) {
    return await this.posService.updateBuyer(
      orderId,
      body ?? {},
      posOrgScope(req.user),
      actorOf(req.user),
      soloSusVentas(req.user),
      req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN'
        ? { userId: req.user.sub, role: req.user.role }
        : undefined
    );
  }

  @Get('receipt/:orderId')
  @ApiOperation({ summary: 'Generate receipt' })
  async generateReceipt(
    @Request() req: { user: JwtUser },
    @Param('orderId') orderId: string,
    @Query('terminalId') terminalId: string
  ) {
    return await this.posService.generateReceipt(
      orderId,
      terminalId ?? 'terminal',
      posOrgScope(req.user)
    );
  }

  @Post('scan')
  @Roles(...GATE_ROLES)
  @ApiOperation({ summary: 'Scan ticket barcode or order publicId' })
  async scanBarcode(
    @Request() req: { user: JwtUser },
    @Body() data: { terminalId: string; barcode: string }
  ) {
    return await this.posService.scanBarcode(
      data.terminalId,
      data.barcode,
      posOrgScope(req.user),
      req.user.role
    );
  }

  @Post('void')
  @Roles(
    'TAQUILLA',
    'TAQUILLA_SUPERVISOR',
    'TAQUILLA_ADMIN',
    'VENUE_MANAGER',
    'ADMIN',
    'SUPER_ADMIN'
  )
  @ApiOperation({ summary: 'Void a taquilla sale (requires manager PIN)' })
  async voidOrder(@Request() req: { user: JwtUser }, @Body() data: VoidOrderDto) {
    await this.posService.assertOrderInOrg(data.orderId, posOrgScope(req.user));
    if (data.sessionId)
      await this.posService.assertSessionInOrg(data.sessionId, posOrgScope(req.user));
    // El cajero y el gerente de recinto solo anulan lo que ellos cobraron; supervisores y administración, lo de su org.
    const cashierId = ['TAQUILLA', 'VENUE_MANAGER'].includes(req.user.role)
      ? req.user.sub
      : undefined;
    return await this.posService.voidOrder({ ...data, cashierId });
  }

  @Post('willcall/lookup')
  @Roles(...PICKUP_ROLES)
  @ApiOperation({ summary: 'Lookup orders for will-call pickup' })
  async willcallLookup(@Request() req: { user: JwtUser }, @Body() data: WillcallLookupDto) {
    return await this.posService.willcallLookup(data.q, posOrgScope(req.user, data.organizationId));
  }

  @Post('willcall/fulfill')
  @Roles(...PICKUP_ROLES)
  @ApiOperation({ summary: 'Mark will-call order as picked up' })
  async willcallFulfill(@Request() req: { user: JwtUser }, @Body() data: WillcallFulfillDto) {
    return await this.posService.willcallFulfill(
      data.orderId,
      req.user.sub,
      data.terminalId,
      posOrgScope(req.user)
    );
  }

  @Post('exchange')
  @ApiOperation({ summary: 'Exchange / upgrade seats (void + new sale)' })
  async exchange(@Request() req: { user: JwtUser }, @Body() data: ExchangeDto) {
    const scope = posOrgScope(req.user);
    await this.posService.assertOrderInOrg(data.orderId, scope);
    await this.posService.assertSessionInOrg(data.sessionId, scope);
    await this.posService.assertTerminalInOrg(data.terminalId, scope);
    return await this.posService.exchange({ ...data, cashierId: req.user.sub });
  }

  @Post('session/cash-drop')
  @ApiOperation({ summary: 'Record mid-shift cash drawer drop' })
  async cashDrop(@Request() req: { user: JwtUser }, @Body() data: CashDropDto) {
    await this.posService.assertSessionInOrg(data.sessionId, posOrgScope(req.user));
    return await this.posService.addCashDrop(
      data.sessionId,
      data.amount,
      req.user.sub,
      data.note,
      data.managerPin
    );
  }

  @Post('session/handoff')
  @ApiOperation({ summary: 'Close current shift and open for another cashier' })
  async handoff(@Request() req: { user: JwtUser }, @Body() data: HandoffDto) {
    await this.posService.assertSessionInOrg(data.sessionId, posOrgScope(req.user));
    return await this.posService.handoff(data);
  }

  @Post('manager-pin')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER', 'PROMOTER')
  @ApiOperation({ summary: 'Set organization manager PIN' })
  async setManagerPin(@Body() data: ManagerPinDto) {
    return await this.posService.setManagerPin(data.organizationId, data.pin, data.currentPin);
  }

  @Post('sale-review')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Supervisor review (manager PIN) of an unresolved sale by its clientSaleId',
  })
  async saleReview(@Request() req: { user: JwtUser }, @Body() data: SaleReviewDto) {
    return await this.posService.reviewSale(data, posOrgScope(req.user), req.user.sub);
  }

  @Post('manager-pin/verify')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify manager PIN' })
  async verifyPin(@Request() req: { user: JwtUser }, @Body() data: VerifyPinDto) {
    const organizationId = posOrgScope(req.user, data.organizationId);
    if (!organizationId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.verifyManagerPin(organizationId, data.pin);
  }

  @Get('z-reports')
  @ApiOperation({ summary: 'List archived Z-reports for organization' })
  async zReports(
    @Request() req: { user: JwtUser },
    @Query('organizationId') organizationId?: string
  ) {
    const orgId = posOrgScope(req.user, organizationId);
    if (!orgId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.listZReports(orgId);
  }

  @Get('sessions/open')
  @Roles('TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Cajas abiertas ahora en la organización' })
  async openSessions(
    @Request() req: { user: JwtUser },
    @Query('organizationId') organizationId?: string
  ) {
    const orgId = posOrgScope(req.user, organizationId);
    if (!orgId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.listOpenSessions(orgId);
  }

  @Post('sessions/:sessionId/close')
  @HttpCode(200)
  @Roles('TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Cerrar una caja que quedó abierta (efectivo contado y motivo)' })
  async closeOpenSession(
    @Request() req: { user: JwtUser },
    @Param('sessionId') sessionId: string,
    @Body() data: CloseOpenSessionDto
  ) {
    const orgId = posOrgScope(req.user, data?.organizationId);
    if (!orgId) {
      throw new ForbiddenException('Sin organización válida');
    }
    await this.posService.assertSessionInOrg(sessionId, orgId);
    return await this.posService.closeOpenSession(sessionId, req.user.sub, data);
  }

  @Post('sync-inventory')
  @ApiOperation({ summary: 'Sync inventory with terminal' })
  async syncInventory(
    @Request() req: { user: JwtUser },
    @Body() data: { terminalId: string; eventId: string }
  ) {
    const terminal = await this.posService.assertTerminalInOrg(
      data.terminalId,
      posOrgScope(req.user)
    );
    await this.posService.assertEventInOrg(data.eventId, terminal.organizationId);
    return await this.posService.syncInventory(data.terminalId, data.eventId);
  }

  @Post('offline/enable/:terminalId')
  @ApiOperation({ summary: 'Enable offline mode' })
  async enableOffline(@Request() req: { user: JwtUser }, @Param('terminalId') terminalId: string) {
    await this.posService.assertTerminalInOrg(terminalId, posOrgScope(req.user));
    return await this.posService.enableOfflineMode(terminalId);
  }

  @Post('offline/sync/:terminalId')
  @ApiOperation({ summary: 'Sync offline transactions' })
  async syncOffline(
    @Request() req: { user: JwtUser },
    @Param('terminalId') terminalId: string,
    @Body() data: SyncOfflineDto
  ) {
    return await this.posService.syncOfflineTransactions(
      terminalId,
      data.transactions,
      posOrgScope(req.user),
      actorOf(req.user)
    );
  }

  @Post('session/end')
  @ApiOperation({ summary: 'End cashier session with cash count (Z-report)' })
  async endSession(@Request() req: { user: JwtUser }, @Body() data: EndSessionDto) {
    await this.posService.assertSessionInOrg(data.sessionId, posOrgScope(req.user));
    const cashierId =
      req.user.role === 'SUPER_ADMIN' && data.cashierId ? data.cashierId : req.user.sub;
    return await this.posService.endCashierSession(
      data.sessionId,
      cashierId,
      data.closingCashCounted,
      data.managerPin,
      data.pendientes,
      data.motivo,
      data.sinLeer
    );
  }

  @Post('pendientes/resolver')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @ApiOperation({ summary: 'La caja devuelve o anula una venta sin red (PIN de gerente y motivo)' })
  async resolvePendingSale(@Request() req: { user: JwtUser }, @Body() data: ResolvePendingDto) {
    if (data.sessionId) {
      await this.posService.assertSessionInOrg(data.sessionId, posOrgScope(req.user));
    }
    return await this.posService.resolvePendingSale(data, posOrgScope(req.user), req.user.sub);
  }

  @Get('pendientes')
  @Roles('TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Ventas sin red sin registrar que dejó algún corte' })
  async pendingSales(
    @Request() req: { user: JwtUser },
    @Query('organizationId') organizationId?: string
  ) {
    const orgId = posOrgScope(req.user, organizationId);
    if (!orgId) {
      throw new ForbiddenException('Sin organización válida');
    }
    const ventas = await this.posService.listPendingSales(orgId);
    if (req.user.role !== 'VENUE_MANAGER') return ventas;
    return ventas.map(({ cliente: _cliente, ...venta }) => venta);
  }

  @Post('pendientes/:clientSaleId/atendida')
  @Roles('TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Administración ya decidió sobre una venta sin registrar' })
  async attendPendingSale(
    @Request() req: { user: JwtUser },
    @Param('clientSaleId') clientSaleId: string,
    @Body() data: AttendPendingDto
  ) {
    const orgId = posOrgScope(req.user, data.organizationId);
    if (!orgId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.attendPendingSale(orgId, clientSaleId, req.user.sub, data.nota);
  }

  @Get('session/summary')
  @ApiOperation({ summary: 'Live shift summary for open session' })
  async sessionSummary(@Request() req: { user: JwtUser }, @Query('sessionId') sessionId: string) {
    const organizationId = posOrgScope(req.user);
    const completo = await this.posService.getSessionSummary(
      sessionId,
      organizationId,
      req.user.sub,
      req.user.role === 'TAQUILLA'
    );
    // El gerente recibe sus ventas y montos sin el correo del comprador (Adam, 25-12-2026). Va sin la llave: en `null`
    // las apps dirían que se vendió sin correo.
    const summary =
      req.user.role === 'VENUE_MANAGER'
        ? {
            ...completo,
            recentSales: completo.recentSales.map(({ buyerEmail: _correo, ...venta }) => venta),
          }
        : completo;
    // Corte ciego: la caja no recibe el esperado ni las sumas de las que sale (ni en la red del navegador).
    if (organizationId && (await this.posService.getPosSettings(organizationId)).blindCount) {
      return redactBlindSummary(summary);
    }
    return summary;
  }

  @Get('settings')
  @ApiOperation({ summary: 'POS settings for the cashier organization' })
  async getPosSettings(@Request() req: { user: JwtUser }) {
    const organizationId = posOrgScope(req.user);
    if (!organizationId) {
      throw new ForbiddenException('Sin organización válida');
    }
    return await this.posService.getPosSettings(organizationId);
  }

  @Post('settings')
  @Roles(
    'TAQUILLA_SUPERVISOR',
    'TAQUILLA_ADMIN',
    'VENUE_MANAGER',
    'PROMOTER',
    'ADMIN',
    'SUPER_ADMIN'
  )
  @ApiOperation({ summary: 'Update POS settings (manager)' })
  async updatePosSettings(
    @Request() req: { user: JwtUser },
    @Body()
    data: {
      posCashVariancePinThreshold?: number;
      posEventsLookbackHours?: number;
      posBlindCount?: boolean;
    }
  ) {
    const organizationId = posOrgScope(req.user);
    if (!organizationId) {
      throw new ForbiddenException('Sin organización válida');
    }
    if (data.posBlindCount !== undefined && !BLIND_COUNT_ADMIN_ROLES.has(req.user.role)) {
      throw new ForbiddenException('Solo un administrador cambia el corte ciego.');
    }
    return await this.posService.updatePosSettings(organizationId, data, req.user.sub);
  }

  @Get('analytics/:terminalId/:period')
  @ApiOperation({ summary: 'Terminal analytics' })
  async getAnalytics(
    @Request() req: { user: JwtUser },
    @Param('terminalId') terminalId: string,
    @Param('period') period: 'TODAY' | 'WEEK' | 'MONTH'
  ) {
    await this.posService.assertTerminalInOrg(terminalId, posOrgScope(req.user));
    return await this.posService.getTerminalAnalytics(terminalId, period);
  }
}
