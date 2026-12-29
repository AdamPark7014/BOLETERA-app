// Lógica pura de Reembolsos (v5): qué se resume arriba, qué botón lleva cada devolución y cómo se dice la fecha.
// Sin React: se prueba con `node --test`. La lectura de lo que manda la API vive en `../../_ticket/refunds.ts`.
import { claveDiaMx, diaMes, diasEntre, horaMx } from '../../../_listas/fechas.ts';

export type DevolucionBase = { status: string; amount: number };

export type ResumenDevoluciones = { pendientes: number; porDevolver: number };

/** Las devoluciones sin cerrar y lo que falta devolver. Las fallidas y en disputa no cuentan: no están «por cerrar». */
export function resumirDevoluciones(filas: readonly DevolucionBase[]): ResumenDevoluciones {
  const abiertas = filas.filter((f) => f.status === 'PENDING');
  return { pendientes: abiertas.length, porDevolver: abiertas.reduce((t, f) => t + f.amount, 0) };
}

/** Lo pendiente primero, de lo más viejo a lo más nuevo; lo cerrado queda como llegó. */
export function pendientesPrimero<T extends { status: string; requestedAt: string | null }>(
  filas: readonly T[]
): T[] {
  const abierta = (f: T) => f.status === 'PENDING';
  return [
    ...filas
      .filter(abierta)
      .sort((a, b) => Date.parse(a.requestedAt ?? '') - Date.parse(b.requestedAt ?? '')),
    ...filas.filter((f) => !abierta(f)),
  ];
}

const DIA = 86_400_000;

/** Días hábiles (lunes a viernes) entre dos instantes, contados desde el día siguiente. */
export function diasHabiles(desde: number, hasta: number): number {
  let n = 0;
  for (let t = desde + DIA; t <= hasta; t += DIA) {
    const dia = new Date(t).getUTCDay();
    if (dia !== 0 && dia !== 6) n += 1;
  }
  return n;
}

/** Cuánto le queda a una devolución pendiente contra el plazo de la casa; `null` si no aplica. */
export function plazoDe(
  f: { status: string; requestedAt: string | null },
  habiles: number,
  ahora = Date.now()
): { vencida: boolean; texto: string } | null {
  const pedido = Date.parse(f.requestedAt ?? '');
  if (f.status !== 'PENDING' || !Number.isFinite(pedido) || habiles <= 0) return null;
  const quedan = habiles - diasHabiles(pedido, ahora);
  if (quedan < 0) {
    const dias = -quedan;
    return {
      vencida: true,
      texto: `Venció hace ${dias} ${dias === 1 ? 'día hábil' : 'días hábiles'}`,
    };
  }
  if (quedan === 0) return { vencida: false, texto: 'Vence hoy' };
  return { vencida: false, texto: `Quedan ${quedan} ${quedan === 1 ? 'día' : 'días'}` };
}

export type Accion = 'completar' | 'orden' | null;

/**
 * Un reembolso pendiente se marca completo (si quien mira puede); en disputa o fallido solo se manda a revisar la orden,
 * porque ahí hay que mirar el pago antes de tocar nada.
 */
export function accionDe(status: string, puedeReembolsar: boolean): Accion {
  if (status === 'PENDING') return puedeReembolsar ? 'completar' : null;
  if (status === 'DISPUTED' || status === 'FAILED') return 'orden';
  return null;
}

export type TonoEstado = 'warn' | 'ok' | 'bad' | 'neutral' | 'info';

export function tonoDevolucion(status: string): TonoEstado {
  if (status === 'PENDING') return 'warn';
  if (status === 'COMPLETED') return 'ok';
  if (status === 'DISPUTED' || status === 'FAILED') return 'bad';
  return 'neutral';
}

export function tonoTransferencia(status: string): TonoEstado {
  if (status === 'PENDING') return 'warn';
  if (status === 'ACCEPTED') return 'ok';
  return 'neutral';
}

/** «Hoy 20:48», «Ayer 18:02», «18 feb 11:35» (hora de México; con el año si no es el actual). */
export function cuandoCorto(valor: string | null | undefined, ahora: Date = new Date()): string {
  const dia = claveDiaMx(valor);
  const hoy = claveDiaMx(ahora);
  if (!valor || !dia || !hoy) return '—';
  const hora = horaMx(valor);
  const atras = diasEntre(dia, hoy);
  if (atras === 0) return `Hoy ${hora}`;
  if (atras === 1) return `Ayer ${hora}`;
  const anio = dia.slice(0, 4);
  const texto = diaMes(dia);
  return anio === hoy.slice(0, 4) ? `${texto} ${hora}` : `${texto} ${anio} ${hora}`;
}

/** Enlace a la orden de una devolución: la pantalla de Órdenes abre la orden elegida desde la dirección. */
export function enlaceOrden(publicId: string): string {
  return `/orders?orden=${encodeURIComponent(publicId)}`;
}

export type CambiosPlazos = {
  settlementBusinessDays?: number;
  bankBusinessDays?: number;
  transferDeadlineDays?: number;
};

export type Plazos = { settlement: number; bank: number; transfer: number };

/** Solo viaja lo que cambió: guardar un plazo no debe pisar los otros dos. */
export function cambiosDe(original: Plazos, editado: Plazos): CambiosPlazos {
  const cambios: CambiosPlazos = {};
  if (editado.settlement !== original.settlement)
    cambios.settlementBusinessDays = editado.settlement;
  if (editado.bank !== original.bank) cambios.bankBusinessDays = editado.bank;
  if (editado.transfer !== original.transfer) cambios.transferDeadlineDays = editado.transfer;
  return cambios;
}

export function hayCambios(c: CambiosPlazos): boolean {
  return Object.keys(c).length > 0;
}

/** Acota un plazo a lo que acepta la API (1 a 90 días). */
export function acotarPlazo(valor: number): number {
  if (!Number.isFinite(valor)) return 1;
  return Math.min(90, Math.max(1, Math.round(valor)));
}
