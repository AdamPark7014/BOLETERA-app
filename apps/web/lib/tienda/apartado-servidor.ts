/**
 * El reloj del apartado es el del servidor (25-12-2026). `GET inventory/holds/status` dice cuánto le queda al apartado
 * propio sin alargarlo. Con un API anterior (404) o sin señal, el reloj sigue como iba.
 */
export type EstadoDelApartado =
  | { tipo: 'vivo'; expiresAt: string }
  | { tipo: 'vencido' }
  | { tipo: 'sin-respuesta' };

/** `ttlSeconds` se cuenta desde ahora en el reloj de ESTE aparato: un teléfono adelantado no acorta el apartado. */
export function leerEstadoApartado(
  status: number,
  body: unknown,
  ahora: number = Date.now()
): EstadoDelApartado {
  const b = (body && typeof body === 'object' ? body : {}) as {
    code?: unknown;
    ttlSeconds?: unknown;
  };
  if (status === 200 && typeof b.ttlSeconds === 'number' && Number.isFinite(b.ttlSeconds)) {
    return {
      tipo: 'vivo',
      expiresAt: new Date(ahora + Math.max(0, b.ttlSeconds) * 1000).toISOString(),
    };
  }
  // `HOLD_CONVERTED` (ya comprados) no es un vencimiento: se deja como está y «Pagar» devuelve su compra.
  if (status === 409 && b.code === 'HOLD_EXPIRED') return { tipo: 'vencido' };
  return { tipo: 'sin-respuesta' };
}

export async function consultarApartado(
  url: string,
  headers: Record<string, string>,
  pedir: typeof fetch = fetch
): Promise<EstadoDelApartado> {
  try {
    const res = await pedir(url, { headers, cache: 'no-store' });
    return leerEstadoApartado(res.status, await res.json().catch(() => null));
  } catch {
    return { tipo: 'sin-respuesta' };
  }
}

/*
 * Renovar el apartado (`POST inventory/holds/renew`): solo si la persona sigue activa en el pago. Con la pestaña abierta sin
 * uso no se renueva, el reloj corre y los lugares vuelven a la venta. El servidor pone además un tope total.
 */

/** Cuánto hace, como máximo, del último toque, tecla o cambio de campo para contar que la persona sigue en el pago. */
export const ACTIVIDAD_RECIENTE_MS = 3 * 60_000;
/** Con este tiempo o menos en el reloj se pide renovar. */
export const RENOVAR_FALTANDO_MS = 2 * 60_000;
export const REINTENTO_RENOVAR_MS = 15_000;

export type Renovacion =
  | { tipo: 'renovado'; expiresAt: string }
  | { tipo: 'vencido' }
  /** Tope, API anterior (404) o ya no es renovable: no se insiste. */
  | { tipo: 'no-mas' }
  | { tipo: 'sin-respuesta' };

const YA_NO_SE_RENUEVA = ['HOLD_RENEW_LIMIT', 'SEAT_PAYING', 'HOLD_NOT_YOURS', 'HOLD_CONVERTED'];

export function leerRenovacion(
  status: number,
  body: unknown,
  ahora: number = Date.now()
): Renovacion {
  const leido = leerEstadoApartado(status, body, ahora);
  if (leido.tipo === 'vivo') return { tipo: 'renovado', expiresAt: leido.expiresAt };
  if (leido.tipo === 'vencido') return { tipo: 'vencido' };
  const code = (body as { code?: unknown } | null)?.code;
  if (status === 404 || (typeof code === 'string' && YA_NO_SE_RENUEVA.includes(code))) {
    return { tipo: 'no-mas' };
  }
  return { tipo: 'sin-respuesta' };
}

export async function renovarApartado(
  url: string,
  holdIds: string[],
  headers: Record<string, string>,
  pedir: typeof fetch = fetch
): Promise<Renovacion> {
  try {
    const res = await pedir(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ holdIds }),
    });
    return leerRenovacion(res.status, await res.json().catch(() => null));
  } catch {
    return { tipo: 'sin-respuesta' };
  }
}

/** Se llama a `latido` cada segundo y a `huboActividad` con cada toque, tecla o cambio de campo. */
export function vigiaDeRenovacion(d: {
  ahora: () => number;
  /** Cuándo vence el apartado, en ms; `NaN` si no se sabe. */
  vence: () => number;
  /** La pantalla se ve y no hay un cobro en curso. */
  enPantalla: () => boolean;
  renovar: () => Promise<Renovacion>;
  alRenovar: (expiresAt: string) => void;
  alVencer: () => void;
}) {
  let actividad = Number.NEGATIVE_INFINITY;
  let proximo = 0;
  let parado = false;
  return {
    huboActividad() {
      actividad = d.ahora();
    },
    async latido() {
      const ahora = d.ahora();
      const faltan = d.vence() - ahora;
      if (parado || ahora < proximo || !d.enPantalla()) return;
      if (!(faltan > 0 && faltan <= RENOVAR_FALTANDO_MS)) return;
      if (ahora - actividad > ACTIVIDAD_RECIENTE_MS) return;
      proximo = ahora + REINTENTO_RENOVAR_MS;
      const r = await d.renovar();
      if (r.tipo === 'renovado') d.alRenovar(r.expiresAt);
      if (r.tipo === 'vencido') d.alVencer();
      if (r.tipo === 'vencido' || r.tipo === 'no-mas') parado = true;
    },
  };
}
