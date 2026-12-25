import { qrDeDuenoAnterior } from './qr-revocado.ts';

/**
 * Qué hace la puerta web SIN RED con un QR (25-12-2026). Este equipo nunca tiene la clave vigente del boleto, así que
 * no puede comprobar la firma:
 *  · un boleto que cambió de dueño no pasa solo: decide el personal y queda anotado;
 *  · uno que ya pasó aquí SIN COMPROBAR tampoco se rechaza solo (lo que entró pudo ser un QR falso): se avisa y decide;
 *  · uno cuya primera pasada sí la comprobó el servidor (con señal) es «ya entró»;
 *  · uno que ya se dejó pasar a mano solo avisa.
 */
export type PasadaLocal = {
  outcome: 'ok' | 'duplicate' | 'unknown' | 'manual';
  scannedAt: string;
  staff?: string;
  zoneId?: string;
  /** La comprobó el servidor (se escaneó con señal). */
  comprobado?: boolean;
};

export type DecisionSinRed =
  | { tipo: 'no-en-lista' }
  | { tipo: 'dueno-anterior' }
  | { tipo: 'sin-comprobar' }
  | { tipo: 'ya-entro-sin-comprobar'; previa: PasadaLocal }
  | { tipo: 'ya-a-mano'; previa: PasadaLocal }
  | { tipo: 'ya-entro'; previa?: PasadaLocal }
  | { tipo: 'no-esta-dentro' }
  | { tipo: 'salida' }
  | { tipo: 'adelante' };

export async function decidirSinRed(opts: {
  qr: { ticketId: string; eventId: string; signature?: string };
  entry: { st: 'S' | 'U'; rk?: string[] } | undefined;
  previa: PasadaLocal | undefined;
  modo: 'ENTRY' | 'EXIT';
  ahoraMs: number;
}): Promise<DecisionSinRed> {
  const { qr, entry, modo } = opts;
  // Un QR que no estaba en la lista no cuenta como pasada: al repetirlo se vuelve a buscar.
  const previa = opts.previa?.outcome === 'unknown' ? undefined : opts.previa;
  if (!entry) return { tipo: 'no-en-lista' };
  if (await qrDeDuenoAnterior(qr.ticketId, qr.eventId, qr.signature, entry.rk, opts.ahoraMs)) {
    return { tipo: 'dueno-anterior' };
  }
  if (modo === 'EXIT') {
    return { tipo: entry.st === 'U' || previa ? 'salida' : 'no-esta-dentro' };
  }
  if (previa?.outcome === 'duplicate' || previa?.comprobado) return { tipo: 'ya-entro', previa };
  // Una lista que ya lo trae usado manda sobre lo anotado aquí sin comprobar.
  if (entry.st === 'U') return { tipo: 'ya-entro' };
  if (previa?.outcome === 'manual') return { tipo: 'ya-a-mano', previa };
  if (previa) return { tipo: 'ya-entro-sin-comprobar', previa };
  if (entry.rk?.length) return { tipo: 'sin-comprobar' };
  return { tipo: 'adelante' };
}
