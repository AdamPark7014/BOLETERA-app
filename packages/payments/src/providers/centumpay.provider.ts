/**
 * CentumPay — pagos a distancia (CheckOut de CentumPay).
 *
 * Flujo, según su Manual de Integración v1.00 (ver `centumpay/contract.ts`):
 *   createIntent  → `get_token` crea la venta; el comprador paga en la ventana
 *                   CheckOut de CentumPay.
 *   handleWebhook → valida `auth` con las llaves de la cuenta y luego CONSULTA
 *                   `token_status`. El cuerpo del aviso nunca decide que una
 *                   orden está pagada, y la orden se busca por el token de la
 *                   venta (firmado), no por datos que no van firmados.
 *   capture       → `token_status` (camino síncrono).
 *   refund        → CentumPay no tiene devoluciones por API: se hacen en su
 *                   portal y aquí se avisa.
 *
 * Solo cobra con una cuenta del panel; no hay llaves globales. Mientras
 * `liveApproved` sea `false`, solo cobran cuentas en modo pruebas.
 */
import {
  CENTUMPAY_CONTRACT,
  centumPayMessage,
  checkoutUrl,
  getTokenData,
  parseSaleStatus,
  parseSaleToken,
  unwrapEnvelope,
  verifyWebhook,
  type CentumPayContract,
  type CentumPayCredentials,
} from '../centumpay/contract';
import { totpCode } from '../centumpay/totp';
import { PaymentError } from '../errors';
import { gatewayWebhookUrl, type GatewayAccount } from '../gateway/account';
import type {
  PaymentCaptureResult,
  PaymentContext,
  PaymentIntentResult,
  PaymentProvider,
  RefundResult,
  SalesChannelType,
  WebhookResult,
} from '../types';
import { resolveContextMoney } from '../types';

/** Lo que la API le pasa al proveedor desde el controlador del aviso. */
export type CentumPayWebhookPayload = {
  body: unknown;
  rawBody?: string;
  headers: Record<string, string | undefined>;
};

function pendingTtlMs(): number {
  const fromEnv = Number(process.env.MP_PENDING_TTL_HOURS);
  const hours = Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 24;
  return hours * 60 * 60 * 1000;
}

/** ¿Esta cuenta puede cobrar hoy? Cuentas reales solo con la homologación aprobada. */
export function centumPayAccountAllowed(
  account: Pick<GatewayAccount, 'testMode'>,
  contract: Pick<CentumPayContract, 'liveApproved'> = CENTUMPAY_CONTRACT
): boolean {
  return (
    Boolean(account.testMode) ||
    contract.liveApproved ||
    // Se enciende en el servidor (CENTUMPAY_LIVE=1) cuando las llaves pasan la comprobación.
    (process.env.CENTUMPAY_LIVE ?? '').trim() === '1'
  );
}

/** CentumPay pinta los acentos como «u00f3»: el texto va sin acentos ni signos raros. */
function plainText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[·•–—]/g, '-')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class CentumPayProvider implements PaymentProvider {
  readonly id = 'centumpay' as const;
  readonly supportedChannels: SalesChannelType[] = ['WEB', 'API'];

  constructor(private readonly contract: CentumPayContract = CENTUMPAY_CONTRACT) {}

  private credentials(account?: GatewayAccount): CentumPayCredentials {
    if (!this.contract.confirmed) {
      throw new PaymentError('NOT_CONFIGURED', 'CentumPay está pendiente de homologación.');
    }
    const c = account?.credentials ?? {};
    const creds: CentumPayCredentials = {
      apiKey: (c.apiKey ?? '').trim(),
      apiSecret: (c.apiSecret ?? '').trim(),
      apiTotp: (c.apiTotp ?? '').trim(),
      apiHash: (c.apiHash ?? '').trim(),
      website: (c.website ?? '').trim() || (account?.webUrl ?? '').replace(/\/$/, ''),
      wlName: (c.wlName ?? '').trim(),
    };
    if (!account || !creds.apiKey || !creds.apiSecret || !creds.apiTotp || !creds.apiHash) {
      throw new PaymentError(
        'NOT_CONFIGURED',
        'CentumPay no tiene llaves en esta cuenta: complétalas en el panel.'
      );
    }
    return creds;
  }

  private async call(
    account: GatewayAccount,
    creds: CentumPayCredentials,
    method: string,
    data: Record<string, unknown>
  ): Promise<unknown> {
    const totp = totpCode(creds.apiTotp, this.contract.totp);
    const body = JSON.stringify(centumPayMessage(creds, totp, method, data));
    const url = account.testMode ? this.contract.apiUrl.test : this.contract.apiUrl.live;
    // CentumPay a veces responde 503 de paso: se reintenta con pausa. En
    // get_token solo ante 5xx (no se sabe si un corte de red alcanzó a crear la venta).
    const pausas = [500, 1_500, 3_000];
    let res: Response | null = null;
    for (let intento = 0; ; intento++) {
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          // El TOTP cambia cada 30 s: cada intento firma de nuevo.
          body:
            intento === 0
              ? body
              : JSON.stringify(
                  centumPayMessage(creds, totpCode(creds.apiTotp, this.contract.totp), method, data)
                ),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        if (method === 'get_token' || intento >= pausas.length) throw error;
        await new Promise((r) => setTimeout(r, pausas[intento]));
        continue;
      }
      if (res.status >= 502 && res.status <= 504 && intento < pausas.length) {
        await new Promise((r) => setTimeout(r, pausas[intento]));
        continue;
      }
      break;
    }
    const raw = await res.text();
    let json: unknown = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = null;
    }
    if (!res.ok && !json) {
      throw new PaymentError('PROVIDER_ERROR', `CentumPay respondió ${res.status}`);
    }
    try {
      return unwrapEnvelope(json);
    } catch (error) {
      throw new PaymentError(
        'PROVIDER_ERROR',
        error instanceof Error ? error.message : 'CentumPay rechazó la llamada'
      );
    }
  }

  private async saleStatus(
    account: GatewayAccount,
    creds: CentumPayCredentials,
    saleToken: string
  ) {
    return parseSaleStatus(
      await this.call(account, creds, 'token_status', {
        web_site: creds.website,
        sale_token: saleToken,
      })
    );
  }

  async createIntent(ctx: PaymentContext): Promise<PaymentIntentResult> {
    const account = ctx.account;
    const creds = this.credentials(account);
    if (!centumPayAccountAllowed(account!, this.contract)) {
      throw new PaymentError(
        'NOT_CONFIGURED',
        'CentumPay aún está en homologación: solo cobra con una cuenta en modo pruebas.'
      );
    }
    const money = resolveContextMoney(ctx);
    if (money.amountMinor <= 0) {
      throw new PaymentError('INVALID_AMOUNT', 'El monto debe ser mayor a cero');
    }
    if (money.currency.toUpperCase() !== 'MXN') {
      throw new PaymentError('INVALID_AMOUNT', 'CentumPay solo cobra en pesos mexicanos');
    }
    const publicId = String(ctx.metadata?.publicId ?? ctx.orderId);
    const eventName = ctx.metadata?.eventName?.trim() || 'Boletos';
    const payload = await this.call(
      account!,
      creds,
      'get_token',
      getTokenData(creds, {
        orderId: ctx.orderId,
        publicId,
        amount: money.amountMinor / 100,
        description: plainText(`${eventName} - orden ${publicId}`).slice(0, 120),
        item: plainText(eventName).slice(0, 80),
        quantity: Number(ctx.metadata?.quantity) || 1,
      })
    );
    const saleToken = parseSaleToken(payload);
    if (!saleToken)
      throw new PaymentError('PROVIDER_ERROR', 'CentumPay no devolvió el token de la venta');
    const payUrl = checkoutUrl(creds, saleToken, Boolean(account!.testMode));
    const expiresAt = new Date(Date.now() + pendingTtlMs());
    return {
      intentId: saleToken,
      externalId: saleToken,
      redirectUrl: payUrl,
      status: 'requires_action',
      metadata: {
        type: 'CENTUMPAY',
        chargeId: saleToken,
        redirectUrl: payUrl,
        expiresAt: expiresAt.toISOString(),
        test: Boolean(account!.testMode),
      },
    };
  }

  async capture(
    intentId: string,
    _externalId?: string,
    account?: GatewayAccount
  ): Promise<PaymentCaptureResult> {
    const creds = this.credentials(account);
    const status = await this.saleStatus(account!, creds, intentId);
    if (status !== 'completed') {
      return {
        success: false,
        externalId: intentId,
        errorCode: status === 'failed' ? 'DECLINED' : 'AWAITING_CONFIRMATION',
        error:
          status === 'failed'
            ? 'CentumPay rechazó el pago'
            : 'El pago aún no está confirmado en CentumPay',
      };
    }
    return { success: true, externalId: intentId, paidAt: new Date() };
  }

  async refund(
    _paymentId: string,
    _amount: number,
    _account?: GatewayAccount
  ): Promise<RefundResult> {
    return {
      success: false,
      refundId: '',
      errorCode: 'PROVIDER_ERROR',
      error:
        'CentumPay no permite devoluciones por API: hazla en el portal de CentumPay (Transacciones).',
    };
  }

  /**
   * Registra en CentumPay la dirección de avisos de esta cuenta
   * (`set_sale_webhook`) y pide un aviso de prueba (`test_sale_webhook`).
   */
  async registerWebhook(account: GatewayAccount): Promise<{ webhookUrl: string }> {
    const creds = this.credentials(account);
    const webhookUrl = gatewayWebhookUrl(account);
    await this.call(account, creds, 'set_sale_webhook', {
      web_site: creds.website,
      webhook_url: webhookUrl,
    });
    await this.call(account, creds, 'test_sale_webhook', { web_site: creds.website });
    return { webhookUrl };
  }

  /**
   * Comprueba las llaves contra CentumPay sin cobrar ni cambiar la dirección de
   * avisos (`test_sale_webhook`). Sirve a sistemas que comparten el comercio
   * con otro que ya recibe los avisos.
   */
  async verifyKeys(account: GatewayAccount): Promise<void> {
    const creds = this.credentials(account);
    await this.call(account, creds, 'test_sale_webhook', { web_site: creds.website });
  }

  async handleWebhook(
    payload: unknown,
    _signature?: string,
    account?: GatewayAccount
  ): Promise<WebhookResult> {
    const creds = this.credentials(account);
    const { body } = (payload ?? {}) as Partial<CentumPayWebhookPayload>;
    if (!verifyWebhook(body, creds)) {
      throw new PaymentError('INVALID_SIGNATURE', 'Aviso de CentumPay con firma inválida');
    }
    const b = (body ?? {}) as Record<string, unknown>;
    const saleToken = typeof b.token === 'string' ? b.token : '';
    // Aviso de prueba de `test_sale_webhook` o evento que no es venta: se acusa y ya.
    if (!saleToken || b.event !== 'sale') return { status: 'pending' };

    // Fuente de verdad: la API de CentumPay, nunca el cuerpo del aviso. Sin
    // orderId: la API busca la orden por el token de la venta. Importe y
    // moneda sí van firmados en `auth`: sirven para cuadrar lo cobrado.
    const status = await this.saleStatus(account!, creds, saleToken);
    const amount = Number(b.amount);
    return {
      intentId: saleToken,
      status,
      ...(Number.isFinite(amount) ? { amount } : {}),
      ...(typeof b.currency === 'string' ? { currency: b.currency.toUpperCase() } : {}),
      rawCode: typeof b.status === 'string' ? b.status : undefined,
    };
  }
}
