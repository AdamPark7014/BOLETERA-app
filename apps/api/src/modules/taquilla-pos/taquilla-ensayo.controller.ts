import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  Injectable,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  InjectThrottlerStorage,
  Throttle,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { clientIp } from '../../common/client-ip';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { TaquillaPosService } from './taquilla-pos.service';
import { actorOf, posOrgScope } from './taquilla-pos.controller';
import type { QuickCheckoutDto } from './taquilla-pos.dto';

type JwtUser = Parameters<typeof actorOf>[0];

/** Cuántas veces por minuto puede ensayar cada persona. */
export const ENSAYOS_POR_MINUTO = 90;

/**
 * Límite por persona, no por la IP que comparten las cajas de un recinto. Va DESPUÉS de JwtAuthGuard: cuenta el `sub` ya
 * verificado (contar el encabezado crudo se saltaba cambiándolo). Sin usuario, cuenta la IP.
 */
@Injectable()
export class LimiteDelEnsayo implements CanActivate {
  constructor(@InjectThrottlerStorage() private readonly contador: ThrottlerStorage) {}

  async canActivate(context: ExecutionContext) {
    const req = context
      .switchToHttp()
      .getRequest<Parameters<typeof clientIp>[0] & { user?: { sub?: string } }>();
    const quien = req.user?.sub ? `usuario:${req.user.sub}` : `ip:${clientIp(req)}`;
    const { isBlocked } = await this.contador.increment(
      `ensayo:${quien}`,
      60_000,
      ENSAYOS_POR_MINUTO,
      60_000,
      'ensayo'
    );
    if (isBlocked) throw new ThrottlerException();
    return true;
  }
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
/** Ausente, o una lista en la que todo cumple. */
const listaDe = (v: unknown, cumple: (x: unknown) => boolean) =>
  v == null || (Array.isArray(v) && v.every(cumple));
const esTexto = (v: unknown) => typeof v === 'string';
const textoOAusente = (v: unknown) => v == null || esTexto(v);
const numeroOAusente = (v: unknown) => v == null || (typeof v === 'number' && Number.isFinite(v));
const logicoOAusente = (v: unknown) => v == null || typeof v === 'boolean';
const FORMAS: unknown[] = ['CASH', 'CARD', 'CHECK', 'COMP'];
const FORMAS_DE_PARTE: unknown[] = ['CASH', 'CARD', 'COMP'];

/** El DTO es solo un tipo: sin esto un cuerpo mal formado reventaba en 500. */
function revisarCuerpo(data: unknown) {
  const venta = esObjeto(data) ? data.checkoutData : undefined;
  if (
    !esObjeto(data) ||
    !esObjeto(venta) ||
    ![data.terminalId, data.sessionId, venta.eventId, venta.offerId].every(esTexto) ||
    ![
      venta.buyerName,
      venta.buyerEmail,
      venta.buyerPhone,
      venta.discountCode,
      venta.compReason,
      venta.managerPin,
      venta.clientSaleId,
    ].every(textoOAusente) ||
    !FORMAS.includes(venta.paymentMethod) ||
    ![venta.quantity, venta.discountPercent].every(numeroOAusente) ||
    ![venta.isComp, venta.mixed].every(logicoOAusente) ||
    !listaDe(venta.paymentParts, (p) => esObjeto(p) && FORMAS_DE_PARTE.includes(p.method)) ||
    !listaDe(
      venta.buyerTypes,
      (t) => esObjeto(t) && esTexto(t.buyerTypeId) && Number.isInteger(t.quantity)
    ) ||
    !listaDe(venta.holdIds, esTexto) ||
    !listaDe(venta.ventasSinRespuesta, esTexto) ||
    !listaDe(venta.seatIds, esTexto)
  ) {
    throw new BadRequestException({
      code: 'INVALID_BODY',
      message: 'La venta llegó incompleta o mal formada. No se calculó el total.',
    });
  }
}

@ApiTags('Taquilla / POS')
@ApiBearerAuth()
@Controller('taquilla')
@UseGuards(JwtAuthGuard, RolesGuard)
// Los mismos que cobran (TaquillaPosController); hay una prueba que los compara.
@Roles(
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'PROMOTER',
  'ADMIN',
  'SUPER_ADMIN'
)
export class TaquillaEnsayoController {
  constructor(private posService: TaquillaPosService) {}

  @Post('checkout/ensayo')
  @HttpCode(200)
  // El freno por IP queda amplio (las cajas de un recinto salen juntas, y sigue frenando a quien invente sesiones); el de
  // cada persona lo pone `LimiteDelEnsayo`, ya con la sesión verificada.
  @Throttle({ default: { limit: 600, ttl: 60_000 }, burst: { limit: 60 } })
  @UseGuards(LimiteDelEnsayo)
  @ApiOperation({ summary: 'Total que se cobraría, sin crear nada' })
  async ensayo(@Request() req: { user: JwtUser }, @Body() data: QuickCheckoutDto) {
    revisarCuerpo(data);
    return await this.posService.ensayarCobro(
      data.terminalId,
      data.sessionId,
      data.checkoutData,
      posOrgScope(req.user),
      actorOf(req.user)
    );
  }
}
