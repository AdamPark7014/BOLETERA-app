import { isRealBuyerEmail } from '../../common/buyer-email';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RedisService } from '../../common/redis.service';
import { assertNotSample } from '../../common/sample-event';
import { renderEmailDocument } from '../notification/email-layout';
import { deviceCodeEmail } from '../notification/email-templates';
import { MailService } from '../notification/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { maskEmail } from './clabe';
import {
  DEVICE_CODE_MAX_ATTEMPTS,
  DEVICE_CODE_TTL_S,
  deviceCodeMatches,
  hashDeviceCode,
  issueDeviceToken,
  newDeviceCode,
} from './order-device';
import type { OrderRequester } from './orders.dto';
import { OrdersService } from './orders.service';

/** Un código nuevo cada 45 s como mucho, y 5 por hora por orden. */
export const DEVICE_CODE_COOLDOWN_S = 45;
export const DEVICE_CODE_HOURLY_LIMIT = 5;

function tooMany(message: string) {
  return new HttpException(
    { statusCode: HttpStatus.TOO_MANY_REQUESTS, message, error: 'Too Many Requests' },
    HttpStatus.TOO_MANY_REQUESTS
  );
}

type StoredCode = { h: string };

/**
 * Confirmar el teléfono del comprador invitado con un código al correo.
 * La regla y el formato del pase viven en `order-device.ts`.
 *
 * Sin Redis no se manda ni se acepta código (503): guardar el código solo en la
 * memoria de una réplica haría que el comprador lo teclee y otra réplica diga
 * que no existe.
 */
@Injectable()
export class OrderDeviceService {
  private readonly logger = new Logger(OrderDeviceService.name);

  constructor(
    private readonly orders: OrdersService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mail: MailService
  ) {}

  async sendDeviceCode(publicId: string, requester: OrderRequester) {
    // También con el enlace de la taquilla: el código llega al correo del comprador, así que solo él lo usa.
    const order = await this.orders.authorizeBuyerAction(publicId, requester, {
      enlaceDeTaquilla: true,
    });
    if (order.status !== 'COMPLETED' && order.status !== 'PARTIALLY_REFUNDED') {
      throw new ConflictException('Tus boletos aparecen aquí en cuanto se confirme el pago.');
    }
    // Venta de taquilla sin correo: el código no llegaría a nadie.
    if (!isRealBuyerEmail(order.buyerEmail)) {
      throw new ConflictException(
        'Esta compra no tiene correo. Pide en taquilla que lo agreguen para recibir el código.'
      );
    }
    const event = await this.prisma.order.findUnique({
      where: { id: order.id },
      select: { event: { select: { title: true, esMuestra: true } } },
    });
    // Comprar muestra no cuesta: con el correo de otra persona, el código sería correo no pedido.
    assertNotSample(event?.event, 'device');
    this.requireRedis();

    const cooldown = await this.redis.acquireLock(
      `orders:devcode:wait:${order.id}`,
      '1',
      DEVICE_CODE_COOLDOWN_S
    );
    if (cooldown === 'TAKEN') {
      throw tooMany('Ya te mandamos un código. Revisa tu correo o pide otro en unos segundos.');
    }
    const sent = await this.redis.incrementWithTtl(`orders:devcode:hour:${order.id}`, 1, 3600);
    if (sent === null) this.requireRedis(true);
    if ((sent ?? 0) > DEVICE_CODE_HOURLY_LIMIT) {
      throw tooMany('Pediste demasiados códigos. Intenta de nuevo en una hora.');
    }

    const code = newDeviceCode();
    const stored: StoredCode = { h: hashDeviceCode(order.id, code) };
    if (!(await this.redis.setJson(this.codeKey(order.id), stored, DEVICE_CODE_TTL_S))) {
      this.requireRedis(true);
    }
    await this.redis.del(this.triesKey(order.id));

    const doc = deviceCodeEmail({
      firstName: order.buyerName?.split(' ')[0] ?? null,
      code,
      eventTitle: event?.event?.title ?? null,
      minutes: DEVICE_CODE_TTL_S / 60,
    });
    const rendered = renderEmailDocument(doc);
    try {
      await this.mail.send({
        to: order.buyerEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (error) {
      await this.redis.del(this.codeKey(order.id));
      this.logger.error(`No salió el código de la orden ${order.publicId}: ${String(error)}`);
      throw new ServiceUnavailableException(
        'No pudimos mandar el código. Intenta de nuevo en un momento.'
      );
    }

    const sentTo = maskEmail(order.buyerEmail);
    this.logger.log(`Código para confirmar teléfono: orden ${order.publicId} → ${sentTo}`);
    return { ok: true, sentTo, expiresInSeconds: DEVICE_CODE_TTL_S };
  }

  async verifyDeviceCode(publicId: string, requester: OrderRequester, rawCode: string) {
    const order = await this.orders.authorizeBuyerAction(publicId, requester, {
      enlaceDeTaquilla: true,
    });
    const code = rawCode.replace(/\D/g, '');
    if (code.length !== 6) throw new BadRequestException('Escribe los 6 dígitos del código.');
    this.requireRedis();

    const stored = await this.redis.getJson<StoredCode>(this.codeKey(order.id));
    if (!stored) {
      throw new BadRequestException('El código venció o ya se usó. Pide uno nuevo.');
    }
    // Contador atómico: intentos en paralelo no se saltan el tope.
    const attempts = await this.redis.incrementWithTtl(
      this.triesKey(order.id),
      1,
      DEVICE_CODE_TTL_S
    );
    if (attempts === null) this.requireRedis(true);
    if ((attempts ?? 0) > DEVICE_CODE_MAX_ATTEMPTS) {
      await this.redis.del(this.codeKey(order.id));
      throw new BadRequestException('Demasiados intentos. Pide un código nuevo.');
    }
    if (!deviceCodeMatches(order.id, code, stored.h)) {
      const left = DEVICE_CODE_MAX_ATTEMPTS - (attempts ?? 0);
      if (left <= 0) {
        await this.redis.del(this.codeKey(order.id));
        throw new BadRequestException('Demasiados intentos. Pide un código nuevo.');
      }
      throw new BadRequestException(
        `El código no coincide. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.`
      );
    }

    // Uso único: el mismo código no confirma un segundo teléfono.
    await this.redis.del(this.codeKey(order.id));
    await this.redis.del(this.triesKey(order.id));
    this.logger.log(`Teléfono confirmado para la orden ${order.publicId}`);
    return issueDeviceToken(order.id);
  }

  /** Al cambiar el correo de la orden, el código que se mandó al anterior deja de servir. */
  async olvidarCodigo(orderId: string): Promise<void> {
    await this.redis.del(this.codeKey(orderId));
    await this.redis.del(this.triesKey(orderId));
  }

  private codeKey(orderId: string) {
    return `orders:devcode:${orderId}`;
  }

  private triesKey(orderId: string) {
    return `orders:devcode:tries:${orderId}`;
  }

  private requireRedis(failed = false) {
    if (failed || !this.redis.isReady) {
      throw new ServiceUnavailableException(
        'No pudimos confirmar tu teléfono en este momento. Intenta de nuevo en un minuto.'
      );
    }
  }
}
