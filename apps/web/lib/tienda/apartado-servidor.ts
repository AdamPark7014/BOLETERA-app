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
  headers: HeadersInit,
  pedir: typeof fetch = fetch
): Promise<EstadoDelApartado> {
  try {
    const res = await pedir(url, { headers, cache: 'no-store' });
    return leerEstadoApartado(res.status, await res.json().catch(() => null));
  } catch {
    return { tipo: 'sin-respuesta' };
  }
}
