/**
 * CONTRATO DE LA API DE CENTUMPAY, confirmado contra su «Manual de Integración
 * Centum Pay» v1.00 (abril 2025), que se descarga desde el portal:
 * CentumPay → Pagos a distancia → Documentación → Descargar.
 *
 * Cómo funciona su API (todo en ese manual):
 *   - Una sola URL por ambiente (`/ecommerce`); cada llamada es un POST JSON con
 *     `{ group: 'wmx_api', method, token, api_key, data }`.
 *   - `token` = HMAC-SHA256(API SECRET, API KEY + TOTP) en hex. El TOTP es de
 *     6 dígitos y 30 s, calculado con la llave API TOTP.
 *   - Toda respuesta es `{ status: { code, description }, payload }`; `code`
 *     "0" es éxito.
 *   - Cobro: `get_token` devuelve el token de la venta; el comprador paga en
 *     `CheckOut?ApiKey=…&Token=…&Hash=API_HASH` (ventana de CentumPay).
 *   - Estado: `token_status` → pending / approved / declined.
 *   - Aviso de pago: CentumPay hace POST con `auth` = HMAC-SHA256(API SECRET,
 *     APIKEY + event + amount + currency + status + token). La dirección se
 *     registra una vez con `set_sale_webhook` y se prueba con `test_sale_webhook`.
 *   - Pruebas: ambiente «testnet» con LLAVES DISTINTAS que se piden a soporte
 *     de CentumPay (no se generan en el portal).
 *   - El manual NO trae devoluciones, cancelación de ligas ni URL de regreso:
 *     las devoluciones se hacen en el portal de CentumPay.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookStatus } from '../types';
import type { TotpOptions } from './totp';

export type CentumPayCredentials = {
  apiKey: string;
  apiSecret: string;
  apiTotp: string;
  apiHash: string;
  /** Sitio con el que se dio de alta el comercio en CentumPay (`web_site`). */
  website: string;
  /** Identificador del cliente que pide `order_details.wl_name`. */
  wlName: string;
};

export type CentumPayChargeInput = {
  orderId: string;
  publicId: string;
  /** En pesos (no centavos). */
  amount: number;
  description: string;
  item: string;
  /** Boletos de la compra. */
  quantity?: number;
};

export type CentumPayEnvelope = {
  status?: { code?: unknown; description?: unknown };
  payload?: unknown;
};

export type CentumPayWebhookBody = {
  event?: unknown;
  auth?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
  token?: unknown;
  order_details?: unknown;
};

export const CENTUMPAY_CONTRACT = {
  /** Revisado contra el manual v1.00. */
  confirmed: true,
  /**
   * Cobro real abierto. Queda en `false` hasta terminar la homologación en el
   * ambiente de pruebas: mientras tanto solo cobran cuentas en modo pruebas.
   */
  liveApproved: false,
  apiUrl: {
    live: 'https://ecommapi-centumpay.centum.mx/ecommerce',
    test: 'https://test-ecommapi-centumpay.centum.mx/ecommerce',
  },
  checkoutUrl: {
    live: 'https://api-centumpay.centum.mx/CheckOut',
    test: 'https://test-api-centumpay.centum.mx/CheckOut',
  },
  group: 'wmx_api',
  /** Valor de ejemplo del manual para `wl_name` si la cuenta no trae otro. */
  defaultWlName: 'wl_centumpay',
  totp: { digits: 6, periodSeconds: 30, algorithm: 'sha1' } satisfies Pick<
    TotpOptions,
    'digits' | 'periodSeconds' | 'algorithm'
  >,
} as const;

export type CentumPayContract = typeof CENTUMPAY_CONTRACT;

function hmacHex(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message, 'utf8').digest('hex');
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** Firma de cada llamada: HMAC-SHA256(API SECRET, API KEY + TOTP). */
export function centumPayToken(
  creds: Pick<CentumPayCredentials, 'apiKey' | 'apiSecret'>,
  totp: string
) {
  return hmacHex(creds.apiSecret, `${creds.apiKey}${totp}`);
}

/** Sobre común de todas las llamadas. */
export function centumPayMessage(
  creds: CentumPayCredentials,
  totp: string,
  method: string,
  data: Record<string, unknown>
) {
  return {
    group: CENTUMPAY_CONTRACT.group,
    method,
    token: centumPayToken(creds, totp),
    api_key: creds.apiKey,
    data,
  };
}

/** Pesos con dos decimales como número (el manual usa enteros en su ejemplo). */
function pesos(amount: number): number {
  return Number(amount.toFixed(2));
}

export function getTokenData(creds: CentumPayCredentials, input: CentumPayChargeInput) {
  const total = pesos(input.amount);
  const cant = Math.max(1, Math.trunc(input.quantity ?? 1) || 1);
  return {
    web_site: creds.website,
    // No está en el manual; probado el 18-12-2026: su ventana deja de pedir lo que el comprador ya nos dio.
    // El correo no se puede quitar ni mandar lleno.
    checkout_options: { client_name: false, client_phone: false, client_address: false },
    order_details: {
      wl_name: creds.wlName || CENTUMPAY_CONTRACT.defaultWlName,
      my_id: input.orderId,
      public_id: input.publicId,
    },
    tx_info: {
      cart: {
        description: input.description,
        // `price` es el importe de la línea y `item_price` el de cada boleto («c/u»).
        concept: [{ item: input.item, cant, price: total, item_price: pesos(total / cant) }],
        discount: 0,
        subtotal: total,
        total,
      },
    },
  };
}

/** Lanza con la descripción de CentumPay si `status.code` no es "0". */
export function unwrapEnvelope(response: unknown): unknown {
  const env = record(response) as CentumPayEnvelope;
  const status = record(env.status);
  const code = text(status.code);
  if (code !== '0') {
    const description = text(status.description) || 'respuesta sin estado';
    throw new Error(`CentumPay ${code || '?'}: ${description}`);
  }
  return env.payload;
}

function firstPayload(payload: unknown): Record<string, unknown> {
  return Array.isArray(payload) ? record(payload[0]) : record(payload);
}

export function parseSaleToken(payload: unknown): string {
  return text(firstPayload(payload).token);
}

export function parseSaleStatus(payload: unknown): WebhookStatus {
  return mapCentumPayStatus(firstPayload(payload).status);
}

export function checkoutUrl(creds: CentumPayCredentials, saleToken: string, test: boolean): string {
  const base = test ? CENTUMPAY_CONTRACT.checkoutUrl.test : CENTUMPAY_CONTRACT.checkoutUrl.live;
  const qs = new URLSearchParams({ ApiKey: creds.apiKey, Token: saleToken, Hash: creds.apiHash });
  return `${base}?${qs.toString()}`;
}

/** Estados del manual: pending / approved / declined. */
export function mapCentumPayStatus(status: unknown): WebhookStatus {
  switch (text(status).toLowerCase()) {
    case 'approved':
      return 'completed';
    case 'declined':
      return 'failed';
    default:
      return 'pending';
  }
}

/** Aviso de pago auténtico: `auth` = HMAC(API SECRET, APIKEY+event+amount+currency+status+token). */
export function verifyWebhook(
  body: unknown,
  creds: Pick<CentumPayCredentials, 'apiKey' | 'apiSecret'>
) {
  const b = record(body) as CentumPayWebhookBody;
  const given = text(b.auth).trim().toLowerCase();
  if (!given) return false;
  const message = `${creds.apiKey}${text(b.event)}${text(b.amount)}${text(b.currency)}${text(b.status)}${text(b.token)}`;
  const expected = Buffer.from(hmacHex(creds.apiSecret, message), 'utf8');
  const actual = Buffer.from(given, 'utf8');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
