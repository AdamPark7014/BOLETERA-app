import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { PaymentService } from '../payment/payment.service';
import { SeasonCheckoutService } from './season-checkout.service';

type BuyerUser = { sub?: string; id?: string };

/** Lado del comprador: abonos a la venta, compra con cobro y «Mis abonos». Basta la sesión. */
@ApiTags('Season')
@Controller('season')
export class SeasonBuyerController {
  constructor(
    private checkout: SeasonCheckoutService,
    private payments: PaymentService
  ) {}

  @Get('public/:orgSlug')
  @ApiOperation({ summary: 'Abonos a la venta de la organización del sitio (sin sesión)' })
  publicPasses(@Param('orgSlug') orgSlug: string) {
    return this.checkout.publicPasses(orgSlug);
  }

  @Post('checkout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Iniciar la compra de un abono (cobro Banorte de las órdenes)' })
  start(
    @Body() body: { seasonPassId?: string; quantity?: number; paymentMethod?: string },
    @CurrentUser() user: BuyerUser
  ) {
    return this.checkout.start(user?.sub || user?.id, body ?? {});
  }

  @Get('checkout/:publicId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Estado de una compra de abono propia' })
  status(@Param('publicId') publicId: string, @CurrentUser() user: BuyerUser) {
    return this.checkout.status(user?.sub || user?.id || '', publicId);
  }

  /** Solo demo, como en membresías: fuera de demo 404; sin sesión 401; ajena 404. */
  @Post('checkout/:publicId/demo-confirm')
  @HttpCode(200)
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Demo: confirmar el pago de una compra de abono propia' })
  async demoConfirm(@Param('publicId') publicId: string, @CurrentUser() user?: BuyerUser) {
    if (!this.payments.isBuyerDemoConfirmAvailable()) throw new NotFoundException();
    const userId = user?.sub || user?.id;
    if (!userId) throw new UnauthorizedException('Inicia sesión para confirmar el pago.');
    const own = await this.checkout.status(userId, publicId);
    return this.payments.confirmBuyerDemoPurchase(own.id, own.publicId);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mis abonos pagados' })
  mine(@CurrentUser() user: BuyerUser) {
    return this.checkout.mine(user?.sub || user?.id || '');
  }
}
