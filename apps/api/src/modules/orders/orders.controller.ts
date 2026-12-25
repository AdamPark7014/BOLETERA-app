import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Request,
  Res,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SalesChannel } from '@prisma/client';
import type { Response } from 'express';
import { clientIp } from '../../common/client-ip';
import { parseSalesChannel } from '../../common/sales-channel';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { GuestSessionService } from '../inventory/guest-session.service';
import { PaymentService } from '../payment/payment.service';
import { BuyerSelfServiceService } from './buyer-self-service.service';
import { CreateOrderDto, RefundPayoutClabeDto, type OrderRequester } from './orders.dto';
import { OrdersService } from './orders.service';
import { DEVICE_HEADER } from './order-device';
import { OrderDeviceService } from './order-device.service';

type OptionalAuthRequest = {
  user?: { sub: string; email?: string; role?: string };
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  ip?: string;
};

@ApiTags('Orders')
@Controller('orders')
export class OrdersController {
  constructor(
    private orders: OrdersService,
    private selfService: BuyerSelfServiceService,
    private payments: PaymentService,
    private devices: OrderDeviceService,
    private guests: GuestSessionService
  ) {}

  /**
   * Sesión de invitado FIRMADA y vigente del header `x-session-id`. Ausente, falsa o vencida no es un error: no rompe la
   * compra, solo no sirve para retomar una orden (ver order-resume.ts).
   */
  private signedGuestSession(raw?: string): string | undefined {
    if (!raw) return undefined;
    try {
      const verified = this.guests.verify(raw);
      return verified?.signed ? verified.id : undefined;
    } catch {
      return undefined;
    }
  }

  @Post()
  @UseGuards(OptionalJwtAuthGuard)
  create(
    @Body() body: CreateOrderDto,
    @Request() req: OptionalAuthRequest,
    @Headers('x-channel') channelHeader?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-session-id') sessionHeader?: string
  ) {
    // `x-channel` es telemetría, no autorización: el servicio degrada a WEB si
    // no hay personal autenticado detrás. El cajero sale del token, así que
    // `x-cashier-id` ya no se lee, y `userId` tampoco viene del cuerpo (F1-01).
    const requestedChannel = parseSalesChannel(channelHeader) ?? SalesChannel.WEB;
    return this.orders.createOrder({
      ...body,
      userId: req.user?.sub,
      actorUserId: req.user?.sub,
      actorRole: req.user?.role,
      channel: requestedChannel,
      untrustedRequest: true,
      guestSessionId: this.signedGuestSession(sessionHeader),
      // Con qué sesión se apartó: es lo que prueba que el apartado es de quien compra (hold-claim.ts).
      holderSessionId: this.guests.holderId(sessionHeader),
      idempotencyKey,
      // IP según el proxy de confianza: el cliente no puede escribir la suya.
      ipAddress: clientIp(req) || undefined,
    });
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  myOrders(@Request() req: { user: { sub: string } }) {
    return this.orders.listForUser(req.user.sub);
  }

  @Get(':publicId/status')
  status(@Param('publicId') publicId: string) {
    return this.orders.getStatus(publicId);
  }

  @Get(':publicId/qrcodes')
  @UseGuards(OptionalJwtAuthGuard)
  qrcodes(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.orders.getQrCodesForOrder(publicId, this.requester(req, accessToken));
  }

  /**
   * Cartera para la app movil. La clave que devuelve ES credencial de entrada:
   * mismo control que los QR, y nunca en logs ni en la URL.
   */
  /**
   * Cartera del usuario autenticado: sus boletos con clave de firma, tenga o no
   * la orden. Es como el destinatario de una transferencia obtiene la suya.
   *
   * VA ANTES de ':publicId/wallet' a proposito: Nest resuelve por orden de
   * declaracion y 'mine' casaria con :publicId.
   */
  @Get('mine/wallet')
  @UseGuards(JwtAuthGuard)
  myWallet(@Request() req: OptionalAuthRequest) {
    // JwtAuthGuard garantiza que hay usuario; el tipo compartido es opcional.
    return this.orders.getWalletForUser(req.user!.sub);
  }

  @Get(':publicId/wallet')
  @UseGuards(OptionalJwtAuthGuard)
  wallet(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.orders.getWalletForOrder(publicId, this.requester(req, accessToken));
  }

  @Get(':publicId/tickets.pdf')
  @UseGuards(OptionalJwtAuthGuard)
  @Header('Content-Type', 'application/pdf')
  async ticketsPdf(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('accessToken') accessToken?: string
  ) {
    const buf = await this.orders.buildTicketsPdf(publicId, this.requester(req, accessToken));
    res.set({
      'Content-Disposition': `attachment; filename="boletera-${publicId}.pdf"`,
    });
    return new StreamableFile(buf);
  }

  @Post(':publicId/cfdi')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  requestCfdi(
    @Param('publicId') publicId: string,
    @Request() req: { user: { sub: string } },
    @Body()
    body: { receptorRfc: string; receptorNombre: string; receptorUsoCfdi?: string }
  ) {
    return this.orders.requestCfdiForBuyer(publicId, req.user.sub, body);
  }

  /**
   * El comprador pide que le reenviemos el boleto. Misma credencial que leer
   * la orden; tope por orden de 1 por minuto y 3 por hora (429 en español).
   * La respuesta trae el correo enmascarado, nunca completo.
   */
  @Post(':publicId/resend')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  resend(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.selfService.resendTickets(publicId, this.requester(req, accessToken));
  }

  /**
   * CLABE y titular para un reembolso PENDING de esta orden que no vuelve a
   * tarjeta. Respuesta y logs con la CLABE enmascarada (últimos 4).
   */
  @Patch(':publicId/refunds/:refundId/clabe')
  @UseGuards(OptionalJwtAuthGuard)
  savePayoutClabe(
    @Param('publicId') publicId: string,
    @Param('refundId') refundId: string,
    @Body() body: RefundPayoutClabeDto,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.selfService.savePayoutClabe(
      publicId,
      refundId,
      this.requester(req, accessToken),
      body
    );
  }

  /**
   * Solo demo: el comprador confirma el pago de SU orden (la pasarela demo no
   * manda IPN). Fuera de demo, o en producción, la ruta no existe (404). Sin
   * credencial, 401; con credencial ajena, 403 (misma regla que leer la orden).
   * La confirmación administrativa `/payments/confirm` no cambia.
   */
  @Post(':publicId/demo-confirm')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  async demoConfirm(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    // La muestra se paga con esta confirmación en cualquier entorno; lo real, solo con la pasarela en demo.
    if (
      !this.payments.isBuyerDemoConfirmAvailable() &&
      !(await this.payments.isSampleOrder(publicId))
    ) {
      throw new NotFoundException();
    }
    if (!req.user?.sub && !accessToken?.trim()) {
      throw new UnauthorizedException('Inicia sesión o abre la orden desde el enlace del correo.');
    }
    const order = await this.orders.authorizeBuyerAction(
      publicId,
      this.requester(req, accessToken)
    );
    return this.payments.confirmBuyerDemoPurchase(order.id, order.publicId);
  }

  /**
   * Tarjeta rechazada: abre otra venta de CentumPay para la misma orden mientras los lugares
   * sigan apartados. Misma credencial que leer la orden.
   */
  @Post(':publicId/retry-payment')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  retryPayment(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    if (!req.user?.sub && !accessToken?.trim()) {
      throw new UnauthorizedException('Inicia sesión o abre la orden desde el enlace del correo.');
    }
    return this.orders.retryCardPayment(publicId, this.requester(req, accessToken));
  }

  @Get(':publicId')
  @UseGuards(OptionalJwtAuthGuard)
  get(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.orders.getForRequester(publicId, this.requester(req, accessToken));
  }

  /**
   * Confirmar este teléfono, paso 1: manda un código de 6 dígitos al correo del
   * comprador. Pide la misma credencial que leer la orden (enlace o sesión).
   */
  @Post(':publicId/device-code')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  sendDeviceCode(
    @Param('publicId') publicId: string,
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.devices.sendDeviceCode(publicId, this.requester(req, accessToken));
  }

  /** Paso 2: con el código correcto devuelve el pase del teléfono (30 días). */
  @Post(':publicId/device-verify')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  verifyDeviceCode(
    @Param('publicId') publicId: string,
    @Body() body: { code?: unknown },
    @Request() req: OptionalAuthRequest,
    @Query('accessToken') accessToken?: string
  ) {
    return this.devices.verifyDeviceCode(
      publicId,
      this.requester(req, accessToken),
      typeof body?.code === 'string' ? body.code : ''
    );
  }

  /** Identidad del solicitante: JWT verificado o token del enlace del correo. */
  private requester(req: OptionalAuthRequest, accessToken?: string): OrderRequester {
    // El pase del teléfono llega en encabezado; el PDF se baja con <a href>, ahí va en `device`.
    const fromHeader = req.headers?.[DEVICE_HEADER];
    const fromQuery = req.query?.device;
    const deviceToken =
      (Array.isArray(fromHeader) ? fromHeader[0] : fromHeader) ||
      (typeof fromQuery === 'string' ? fromQuery : undefined);
    return { userId: req.user?.sub, email: req.user?.email, accessToken, deviceToken };
  }
}
