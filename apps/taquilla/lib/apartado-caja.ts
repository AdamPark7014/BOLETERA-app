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
  | { tipo: 'VENCIDO' | 'AJENO' | 'PAGANDO' | 'VENDIDO' | 'SIN_API' }
  /** `mensaje`: lo que contestó el servidor de hoy cuando no es ninguno de los casos de arriba. */
  | { tipo: 'SIN_RESPUESTA'; mensaje?: string };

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
  // API anterior: no sabe de renovar (su 404 no trae código). No se suelta nada; el reloj sigue como iba. Un 404 con
  // código es del servidor de hoy (por ejemplo, el apartado ya no existe): no se le llama «servidor viejo».
  if (status === 404 && !b.code) return { tipo: 'SIN_API' };
  if (status === 404 && typeof b.message === 'string') {
    return { tipo: 'SIN_RESPUESTA', mensaje: b.message };
  }
  if (status === 409) {
    if (b.code === 'HOLD_EXPIRED') return { tipo: 'VENCIDO' };
    if (b.code === 'HOLD_NOT_YOURS') return { tipo: 'AJENO' };
    if (b.code === 'SEAT_PAYING') return { tipo: 'PAGANDO' };
    if (b.code === 'HOLD_CONVERTED') return { tipo: 'VENDIDO' };
    if (b.code === 'HOLD_RENEW_LIMIT') return { tipo: 'TOPE', vence: fecha(b.expiresAt) };
  }
  return { tipo: 'SIN_RESPUESTA' };
}

/**
 * Cuándo vence un apartado recién hecho, en el reloj de ESTE equipo: ahora más lo que el servidor dice que falta. Una PC
 * adelantada o atrasada ya no lo acorta ni lo alarga.
 */
export function venceAqui(
  r: { expiresAt: string; ttlSeconds?: number },
  ahora: number = Date.now()
): number {
  return r.ttlSeconds && r.ttlSeconds > 0 ? ahora + r.ttlSeconds * 1000 : Date.parse(r.expiresAt);
}

/** Antes de abrir la terminal: null si el servidor confirmó el apartado; si no, lo que se le dice a la cajera. */
export function motivoParaNoCobrar(estado: EstadoApartado): string | null {
  if (estado.tipo === 'VIVO' && !estado.pagando) return null;
  switch (estado.tipo) {
    case 'VIVO':
    case 'PAGANDO':
      return 'Esos lugares ya se están cobrando. No se cobró: revísalo en Buscar.';
    case 'VENCIDO':
      return 'El apartado venció. No se cobró: elige los lugares otra vez.';
    case 'AJENO':
      return 'Ese apartado ya no es de esta caja. No se cobró: elige los lugares otra vez.';
    case 'VENDIDO':
      return 'Esos lugares ya aparecen vendidos. No se cobró: revísalo en Buscar.';
    case 'TOPE':
      return 'Ya no queda tiempo para cobrar con terminal. No se cobró: quita los lugares y vuelve a apartarlos.';
    case 'SIN_API':
      return 'La versión del servidor no lo soporta. No se cobró: actualiza el servidor antes de cobrar.';
    default:
      return estado.mensaje
        ? `${estado.mensaje} No se cobró.`
        : 'No se pudo confirmar el apartado. No se cobró: revisa la conexión y vuelve a cobrar.';
  }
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
