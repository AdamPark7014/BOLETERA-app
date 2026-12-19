import { timingSafeEqual } from 'crypto';

/** Cabeceras con las que el SSR de la tienda reenvía la IP real del comprador. */
export const SSR_CLIENT_IP_HEADER = 'x-bt-client-ip';
export const SSR_KEY_HEADER = 'x-bt-ssr-key';

type RequestLike = {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
};

function header(req: RequestLike, name: string): string | undefined {
  const value = req.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Acepta solo una IP v4/v6 razonable; cualquier otra cosa se descarta. */
function plausibleIp(value: string | undefined): string | undefined {
  const ip = value?.split(',')[0]?.trim();
  if (!ip || ip.length > 45) return undefined;
  return /^[0-9a-fA-F:.]+$/.test(ip) ? ip : undefined;
}

/**
 * IP del cliente para limitar peticiones y registrar auditoría.
 *
 * 19-12-2026: la tienda pide al API desde su servidor (SSR), así que `req.ip` era la
 * misma IP interna para todos los compradores: con 10 visitas por segundo el limitador
 * cortaba a todos («No pudimos cargar»). Si la petición trae `x-bt-ssr-key` igual a
 * `SSR_FORWARD_SECRET`, se confía en `x-bt-client-ip`. Sin el secreto (o si no
 * coincide) esa cabecera se ignora: un cliente no puede elegir su propia IP.
 */
export function clientIp(req: RequestLike, secret = process.env.SSR_FORWARD_SECRET): string {
  if (secret && secret.length >= 16) {
    const key = header(req, SSR_KEY_HEADER);
    if (key && sameSecret(key, secret)) {
      const forwarded = plausibleIp(header(req, SSR_CLIENT_IP_HEADER));
      if (forwarded) return forwarded;
    }
  }
  return req.ip ?? '';
}
