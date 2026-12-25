// «Renovar el apartado» en la caja (25-12-2026): alargar el MISMO apartado, nunca soltarlo y volver a apartar. Aquí va
// solo lo que se puede probar sin navegador; las llamadas están en `pos.ts`.

/** Con menos de esto se avisa en pantalla, y se alarga solo si la cajera sigue en la venta. */
export const AVISAR_DESDE_MS = 120_000;
/** «Sigue en la venta»: tocó, tecleó o cambió un campo hace menos de esto. */
export const ACTIVA_DURANTE_MS = 180_000;
/** Entre un intento de alargar y el siguiente, para no repetirlo cada segundo si no hay respuesta. */
export const ENTRE_INTENTOS_MS = 15_000;
/** Con el tope a menos de esto, el aviso lo dice. */
const DECIR_TOPE_MS = 300_000;

export type EstadoApartado =
  /** `vence` y `tope` en el reloj de este equipo. */
  | { tipo: 'VIVO'; vence: number; tope: number | null; pagando: boolean }
  | { tipo: 'TOPE'; vence: number | null }
  | { tipo: 'VENCIDO' | 'AJENO' | 'PAGANDO' | 'VENDIDO' | 'SIN_API' | 'SIN_RESPUESTA' };

const fecha = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Respuesta de `staff/holds/renew` y `staff/holds/status`. `status` 0 = no hubo respuesta. */
export function leerApartado(
  status: number,
  body: unknown,
  ahora: number = Date.now()
): EstadoApartado {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (status >= 200 && status < 300 && typeof b.ttlSeconds === 'number') {
    // El vencimiento del servidor, contado desde ahora: un equipo adelantado no acorta ni alarga el apartado.
    const vence = ahora + Math.max(0, b.ttlSeconds) * 1000;
    const expira = fecha(b.expiresAt);
    const hasta = fecha(b.renewableUntil);
    return {
      tipo: 'VIVO',
      vence,
      tope: expira != null && hasta != null ? vence + Math.max(0, hasta - expira) : null,
      pagando: b.paying === true,
    };
  }
  // API anterior: no sabe de renovar. No se suelta nada; el reloj sigue como iba.
  if (status === 404) return { tipo: 'SIN_API' };
  if (status === 409) {
    if (b.code === 'HOLD_EXPIRED') return { tipo: 'VENCIDO' };
    if (b.code === 'HOLD_NOT_YOURS') return { tipo: 'AJENO' };
    if (b.code === 'SEAT_PAYING') return { tipo: 'PAGANDO' };
    if (b.code === 'HOLD_CONVERTED') return { tipo: 'VENDIDO' };
    if (b.code === 'HOLD_RENEW_LIMIT') return { tipo: 'TOPE', vence: fecha(b.expiresAt) };
  }
  return { tipo: 'SIN_RESPUESTA' };
}

/** ¿Toca alargar el apartado sin que la cajera lo pida? Quedan 2 minutos o menos y siguió en la venta hace poco. */
export function tocaRenovar(p: {
  ahora: number;
  quedaMs: number;
  ultimaActividad: number;
  ultimoIntento: number;
}): boolean {
  return (
    p.quedaMs > 0 &&
    p.quedaMs <= AVISAR_DESDE_MS &&
    p.ahora - p.ultimaActividad <= ACTIVA_DURANTE_MS &&
    p.ahora - p.ultimoIntento >= ENTRE_INTENTOS_MS
  );
}

export function reloj(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** El aviso de «falta poco»; null mientras no haga falta. */
export function avisoDeApartado(p: {
  ahora: number;
  vence: number;
  /** Hasta cuándo se puede alargar, si el servidor ya lo dijo. */
  tope: number | null;
  /** El API es anterior y no sabe renovar. */
  sinRenovar: boolean;
}): { texto: string; renovable: boolean } | null {
  const queda = p.vence - p.ahora;
  if (queda <= 0 || queda > AVISAR_DESDE_MS) return null;
  if (!p.sinRenovar && p.tope != null && p.vence >= p.tope) {
    return {
      texto: `Ya no se puede alargar: cobra antes de ${reloj(queda)} o los lugares se liberan.`,
      renovable: false,
    };
  }
  const maximo =
    !p.sinRenovar && p.tope != null && p.tope - p.ahora <= DECIR_TOPE_MS
      ? ` Tiempo máximo: ${reloj(p.tope - p.ahora)}.`
      : '';
  return {
    texto: `Los lugares apartados vencen en ${reloj(queda)}.${maximo}`,
    renovable: !p.sinRenovar,
  };
}
