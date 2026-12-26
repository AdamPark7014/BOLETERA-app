import { createHmac, timingSafeEqual } from 'node:crypto';
import { requireTicketQrSecret } from '../auth/jwt-secret';

/**
 * Enlace de la orden que genera la taquilla (26-12-2026). Antes la taquilla rotaba el token de acceso de la orden y,
 * 24 h después, el enlace del correo del comprador dejaba de abrir. Este enlace es aparte: va firmado, no se guarda
 * y no toca `accessTokenHash`, así que nunca invalida el del comprador y pedirlo dos veces da dos enlaces válidos.
 *
 * - Clave propia: se deriva de TICKET_QR_SECRET con un contexto exclusivo; no es la firma de las sesiones.
 * - Atado a la orden y a su organización; vence unos días después del evento (quien compra en taquilla para dentro de
 *   meses y no dio correo solo tiene este enlace).
 * - Revocable: reembolsada, cancelada o con todos sus boletos transferidos, la orden solo enseña su estado; al borrar la
 *   cuenta (`accessTokenAt` vacío) deja de abrir. No depende de la hora del token: cada correo lo rota y eso mataría el
 *   enlace de WhatsApp antes del evento. Rotar TICKET_QR_SECRET apaga todos.
 * - Solo sirve para VER la compra: no autoriza acciones del comprador ni los códigos de los boletos.
 * - El enlace nunca se escribe en logs.
 */
const PREFIJO = 's1.';
const CONTEXTO = 'blackticket:enlace-de-orden-taquilla:v1';
const DIA_MS = 24 * 60 * 60 * 1000;
/** Días que el enlace sigue abriendo después de que termina el evento. */
export const DIAS_TRAS_EL_EVENTO = 7;

export interface OrdenDelEnlace {
  id: string;
  organizationId: string;
  accessTokenAt: Date | null;
}

function clave(): Buffer {
  return createHmac('sha256', requireTicketQrSecret()).update(CONTEXTO).digest();
}

function firma(orden: OrdenDelEnlace, vence: number): string {
  return createHmac('sha256', clave())
    .update(`${orden.id}|${orden.organizationId}|${vence}`)
    .digest('base64url');
}

/** Hasta cuándo abre (ms): DIAS_TRAS_EL_EVENTO después del fin del evento, o de ahora si el evento ya pasó. */
export function venceElEnlace(finDelEvento: Date | null, ahora = Date.now()): number {
  return Math.max(finDelEvento?.getTime() ?? ahora, ahora) + DIAS_TRAS_EL_EVENTO * DIA_MS;
}

export function firmarEnlace(orden: OrdenDelEnlace, vence: number): string {
  if (!orden.accessTokenAt) throw new Error('La orden ya no tiene acceso: no se firma el enlace.');
  return `${PREFIJO}${vence.toString(36)}.${firma(orden, vence)}`;
}

export function esEnlaceFirmado(token: string | null | undefined): token is string {
  return typeof token === 'string' && token.startsWith(PREFIJO);
}

/** ¿Este enlace firmado abre esta orden ahora? Comparación en tiempo constante. */
export function enlaceAbre(token: string, orden: OrdenDelEnlace, ahora = Date.now()): boolean {
  if (!esEnlaceFirmado(token) || !orden.accessTokenAt) return false;
  const partes = token.slice(PREFIJO.length).split('.');
  if (partes.length !== 2) return false;
  const [venceTexto, dada] = partes as [string, string];
  if (!/^[0-9a-z]{1,12}$/.test(venceTexto)) return false;
  const vence = parseInt(venceTexto, 36);
  if (!Number.isSafeInteger(vence) || vence < ahora) return false;
  const esperada = Buffer.from(firma(orden, vence));
  const recibida = Buffer.from(dada);
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}
