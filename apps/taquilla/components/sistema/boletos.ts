/** Cómo se dicen los boletos en Entregar, Buscar y Puerta. El API manda `Sección-Fila-Asiento`; general, `GA`. */

import { formatTime } from '@boletera/ui';

export type BoletoDicho = { zona: string; linea: string; numero: string | null };

export function boletoDe(seatInfo: string | null | undefined): BoletoDicho {
  const v = String(seatInfo ?? '').trim();
  const partes = v.split('-');
  if (partes.length >= 3) {
    const numero = partes[partes.length - 1]!;
    const fila = partes[partes.length - 2]!;
    const zona = partes.slice(0, -2).join('-');
    if (fila === 'GA') return { zona, linea: 'Entrada general', numero: null };
    return { zona, linea: `Fila ${fila} · Asiento ${numero}`, numero };
  }
  if (!v || v === 'GA' || v === 'ORDER') {
    return { zona: 'Entrada general', linea: 'Sin asiento numerado', numero: null };
  }
  return { zona: partes.join(' · '), linea: 'Boleto', numero: null };
}

/** «Platea baja · Fila H · 5 y 6», «Fila AB · 5 a 8» o «2 entradas generales». */
export function lugaresDe(infos: readonly string[]): string {
  const filas = new Map<string, number[]>();
  const sueltos = new Map<string, number>();
  for (const info of infos) {
    const b = boletoDe(info);
    if (b.numero == null) {
      sueltos.set(b.zona, (sueltos.get(b.zona) ?? 0) + 1);
      continue;
    }
    const clave = b.linea.slice(0, b.linea.indexOf(' · Asiento'));
    const llave = `${b.zona} · ${clave}`;
    filas.set(llave, [...(filas.get(llave) ?? []), Number(b.numero) || 0]);
  }
  const partes = [...filas].map(([llave, nums]) => `${llave} · ${lista(nums)}`);
  for (const [zona, n] of sueltos) partes.push(n > 1 ? `${zona} · ${n} entradas` : zona);
  return partes.length > 2 ? `${partes.length} zonas y filas` : partes.join(' / ');
}

function lista(nums: number[]): string {
  const o = [...nums].sort((a, b) => a - b);
  if (o.length > 2 && o.every((n, i) => i === 0 || n === o[i - 1]! + 1)) {
    return `${o[0]} a ${o[o.length - 1]}`;
  }
  if (o.length === 1) return String(o[0]);
  return `${o.slice(0, -1).join(', ')}\u00a0y\u00a0${o[o.length - 1]}`;
}

export function iniciales2(nombre: string | null | undefined): string {
  const p = String(nombre ?? '')
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return ((p[0]?.[0] ?? '·') + (p.length > 1 ? (p[p.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

/** Hora de la caja, la misma de la píldora del turno: no depende de la zona con que quedó puesto el equipo. */
export function hora(iso: string): string {
  return formatTime(iso);
}

const ESTADOS: Record<string, string> = {
  SOLD: 'Vendido',
  USED: 'Ya entró',
  SCANNED: 'Ya entró',
  VOID: 'Anulado',
  VOIDED: 'Anulado',
  CANCELLED: 'Anulado',
  REFUNDED: 'Reembolsado',
  TRANSFERRED: 'Transferido',
  RESERVED: 'Apartado',
};

export const estadoBoleto = (s: string): string => ESTADOS[s] ?? s;
