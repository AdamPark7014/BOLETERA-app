import { authHeaders, getToken } from './auth';

/**
 * Credencial del comprador invitado sobre su propia orden.
 *
 * Sin `'use client'` a propósito: la cáscara de servidor de `/orders/[publicId]`
 * importa el nombre del parámetro de la URL, y en un módulo marcado como
 * cliente ese import se convertiría en una referencia opaca.
 *
 * `publicId` dejó de ser credencial: `GET /orders/:publicId`, `/qrcodes` y
 * `/tickets.pdf` devuelven 403 si no llega ni JWT ni `accessToken`. El API
 * entrega ese token UNA SOLA VEZ, en la respuesta de creación, y lo guarda
 * hasheado. Si se pierde, no hay forma de recuperarlo desde el cliente.
 *
 * Por eso lo persistimos en dos sitios con propósitos distintos:
 *
 *   · `localStorage`, por orden → el mismo navegador vuelve a la orden sin
 *     arrastrar el token en la URL (historial, `Referer`, capturas).
 *   · el querystring `?t=` de `/orders/{publicId}` → el correo de confirmación
 *     lleva ese enlace y el comprador puede abrirlo en otro dispositivo.
 *
 * Al abrir un enlace con `?t=` lo archivamos en `localStorage`, de modo que las
 * visitas siguientes desde ese dispositivo ya no dependan del correo.
 */

/** Parámetro en NUESTRAS urls. El API lo espera como `accessToken`. */
export const ORDER_TOKEN_PARAM = 't';

/** Parámetro que entiende el API en `?accessToken=…`. */
export const API_ORDER_TOKEN_PARAM = 'accessToken';

const STORAGE_PREFIX = 'boletera_order_token:';

function storageKey(publicId: string) {
  return `${STORAGE_PREFIX}${publicId}`;
}

export function saveOrderAccessToken(publicId: string, token: string | null | undefined): void {
  if (typeof window === 'undefined' || !publicId || !token) return;
  try {
    window.localStorage.setItem(storageKey(publicId), token);
  } catch {
    /* almacenamiento bloqueado: seguimos con el token en la URL */
  }
}

export function readStoredOrderAccessToken(publicId: string): string | null {
  if (typeof window === 'undefined' || !publicId) return null;
  try {
    return window.localStorage.getItem(storageKey(publicId));
  } catch {
    return null;
  }
}

export function forgetOrderAccessToken(publicId: string): void {
  if (typeof window === 'undefined' || !publicId) return;
  try {
    window.localStorage.removeItem(storageKey(publicId));
  } catch {
    /* nada que hacer */
  }
}

/**
 * Token efectivo para esta orden: primero el del enlace (puede ser un
 * dispositivo nuevo), luego el archivado. El del enlace se archiva de paso.
 */
export function resolveOrderAccessToken(publicId: string, urlToken?: string | null): string | null {
  const fromUrl = urlToken?.trim();
  if (fromUrl) {
    // El enlace de la taquilla (`s1.…`) solo deja ver la compra: no pisa el token del correo ya guardado, que sí
    // permite reenviar, reembolsar y confirmar el teléfono.
    if (fromUrl.startsWith('s1.')) return readStoredOrderAccessToken(publicId) ?? fromUrl;
    saveOrderAccessToken(publicId, fromUrl);
    return fromUrl;
  }
  return readStoredOrderAccessToken(publicId);
}

/**
 * Pase del teléfono confirmado (Adam, 19-12-2026: «si no cualquiera con ese link
 * puede entrar»). El enlace del correo abre la compra; el QR, la cartera y el PDF
 * piden además este pase, que se gana con el código de 6 dígitos que llega al
 * correo o que el API entrega al navegador que compró. Vive solo en este navegador.
 */
const DEVICE_PREFIX = 'boletera_order_device:';
export const DEVICE_HEADER = 'x-bt-device';
/** Código del 403 cuando falta confirmar el teléfono. */
export const DEVICE_REQUIRED_CODE = 'DEVICE_VERIFICATION_REQUIRED';

export function saveOrderDeviceToken(publicId: string, token: string | null | undefined): void {
  if (typeof window === 'undefined' || !publicId || !token) return;
  try {
    window.localStorage.setItem(`${DEVICE_PREFIX}${publicId}`, token);
  } catch {
    /* almacenamiento bloqueado: se pedirá el código en cada visita */
  }
}

export function readOrderDeviceToken(publicId: string): string | null {
  if (typeof window === 'undefined' || !publicId) return null;
  try {
    return window.localStorage.getItem(`${DEVICE_PREFIX}${publicId}`);
  } catch {
    return null;
  }
}

export function deviceHeaders(publicId: string): Record<string, string> {
  const device = readOrderDeviceToken(publicId);
  return device ? { [DEVICE_HEADER]: device } : {};
}

/** ¿Hay ALGO con lo que autenticarse? Token de invitado o sesión iniciada. */
export function hasOrderCredential(token: string | null | undefined): boolean {
  return Boolean(token?.trim()) || Boolean(getToken());
}

/** Ruta interna a la orden conservando la credencial del invitado. */
export function orderPath(
  publicId: string,
  token?: string | null,
  suffix = '',
  extraParams?: Record<string, string | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(extraParams ?? {})) {
    if (value) params.set(key, value);
  }
  // El token va al final para que se lea antes el resto de la URL en el correo.
  if (token?.trim()) params.set(ORDER_TOKEN_PARAM, token.trim());
  const query = params.toString();
  return `/orders/${publicId}${suffix}${query ? `?${query}` : ''}`;
}

/**
 * URL del API para un recurso de la orden con la credencial en el querystring.
 * `tickets.pdf` se descarga con `<a href>`, así que ahí no hay headers: el
 * token TIENE que viajar en la URL.
 */
export function orderApiUrl(
  apiBase: string,
  publicId: string,
  suffix = '',
  token?: string | null,
  device?: string | null
): string {
  const url = `${apiBase}/orders/${publicId}${suffix}`;
  const params = new URLSearchParams();
  const trimmed = token?.trim();
  if (trimmed) params.set(API_ORDER_TOKEN_PARAM, trimmed);
  // Solo para descargas con <a href> (PDF), que no mandan encabezados.
  if (device?.trim()) params.set('device', device.trim());
  const query = params.toString();
  return query ? `${url}?${query}` : url;
}

export type OrderFetchResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      forbidden: boolean;
      notFound: boolean;
      message: string;
      /** `DEVICE_VERIFICATION_REQUIRED` cuando falta confirmar el teléfono. */
      code?: string;
    };

/**
 * Lectura autenticada de un recurso de la orden. Manda el token si lo hay y
 * SIEMPRE el JWT si existe: un comprador con sesión iniciada que abre el enlace
 * de otro correo suyo debe seguir entrando aunque el token ya no esté.
 */
export async function fetchOrderResource<T>(
  apiBase: string,
  publicId: string,
  suffix: string,
  token: string | null | undefined,
  init?: RequestInit
): Promise<OrderFetchResult<T>> {
  try {
    const res = await fetch(orderApiUrl(apiBase, publicId, suffix, token), {
      ...init,
      headers: { ...authHeaders(), ...deviceHeaders(publicId), ...init?.headers },
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        message?: string | string[];
        code?: string;
      };
      const message = Array.isArray(body.message)
        ? body.message.join('. ')
        : body.message || 'No se pudo leer la orden';
      return {
        ok: false,
        status: res.status,
        forbidden: res.status === 401 || res.status === 403,
        notFound: res.status === 404,
        message,
        code: body.code,
      };
    }
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return {
      ok: false,
      status: 0,
      forbidden: false,
      notFound: false,
      message: 'No pudimos conectar con el servidor. Revisa tu conexión.',
    };
  }
}
