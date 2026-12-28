// Liquidaciones del panel (v5): lectura de `GET /admin/payouts`, las reglas de qué significa cada una y la lista de meses
// que se pueden generar. Módulo puro (sin React) para probarlo con `node --test`.
import { claveDiaMx, diaMesAnio, diaMes, partesDeClave } from '../../_listas/fechas.ts';
import { numero, rec, texto } from '../../_listas/leer.ts';

export type Liquidacion = {
  id: string;
  bruto: number;
  comision: number;
  neto: number;
  moneda: string | null;
  mezclada: boolean;
  estado: string;
  referencia: string | null;
  desde: string | null;
  hasta: string | null;
};

export function leerLiquidacion(raw: unknown): Liquidacion | null {
  const f = rec(raw);
  const id = texto(f.id);
  const bruto = numero(f.grossRevenue);
  const comision = numero(f.commission);
  const neto = numero(f.netAmount);
  if (!id || bruto == null || comision == null || neto == null) return null;
  return {
    id,
    bruto,
    comision,
    neto,
    moneda: texto(f.currency),
    mezclada: f.currencyAmbiguous === true,
    estado: texto(f.status) ?? 'PENDING',
    referencia: texto(f.referenceId),
    desde: texto(f.periodStart),
    hasta: texto(f.periodEnd),
  };
}

export function leerLiquidaciones(payload: unknown): Liquidacion[] {
  const f = rec(payload);
  const lista = Array.isArray(f.payouts) ? f.payouts : [];
  // Sin una sola venta el API no sabe la moneda y la marca «ambigua»; con cero monedas no hay nada que mezclar.
  const sinVentas = Array.isArray(f.currencies) && f.currencies.length === 0;
  return lista.flatMap((item) => {
    const l = leerLiquidacion(item);
    if (!l) return [];
    return [sinVentas ? { ...l, mezclada: false, moneda: l.moneda ?? 'MXN' } : l];
  });
}

/**
 * Lo que de verdad significa cada liquidación (regla de la API, 20-12):
 * - favor: neto mayor a cero, se paga.
 * - contra: neto negativo (las devoluciones del mes superaron las ventas). No se paga ni se pierde: se descuenta de la
 *   siguiente liquidación.
 * - aplicado: un saldo en contra que ya se descontó (COMPLETED con importe negativo y referencia «ARRASTRADO:<id>»).
 *   Es un saldo aplicado, no un pago.
 * - cero: neto en cero, no hay nada que pagar.
 */
export type TipoLiquidacion = 'favor' | 'contra' | 'aplicado' | 'cero';

export function tipoDe(l: Liquidacion): TipoLiquidacion {
  if (l.neto < 0) return l.estado === 'COMPLETED' ? 'aplicado' : 'contra';
  if (l.neto === 0 && l.estado !== 'COMPLETED') return 'cero';
  return 'favor';
}

/** Id de la liquidación en la que se descontó un saldo aplicado. */
export function descontadaEn(l: Liquidacion): string | null {
  const ref = l.referencia ?? '';
  return ref.startsWith('ARRASTRADO:') ? ref.slice('ARRASTRADO:'.length) : null;
}

/** Solo se paga un saldo a favor abierto: el API rechaza pasar a proceso uno en contra o en cero. */
export function esPagable(l: Liquidacion): boolean {
  return tipoDe(l) === 'favor' && (l.estado === 'PENDING' || l.estado === 'PROCESSING');
}

export const ESTADO: Record<string, string> = {
  PENDING: 'Pendiente',
  PROCESSING: 'En proceso',
  COMPLETED: 'Completo',
  FAILED: 'Fallido',
  CANCELLED: 'Cancelado',
};

export type Tono = 'ok' | 'warn' | 'bad' | 'gold' | 'neutral';

/** Palabra y color del estado, con los casos de saldo en contra, aplicado y en cero. */
export function estadoDe(l: Liquidacion): { texto: string; tono: Tono } {
  const tipo = tipoDe(l);
  if (tipo === 'aplicado') return { texto: 'Saldo aplicado', tono: 'neutral' };
  if (tipo === 'contra') return { texto: 'Saldo en contra', tono: 'warn' };
  if (tipo === 'cero') return { texto: 'Sin saldo', tono: 'neutral' };
  const tono: Tono =
    l.estado === 'COMPLETED'
      ? 'ok'
      : l.estado === 'FAILED'
        ? 'bad'
        : l.estado === 'PROCESSING'
          ? 'gold'
          : l.estado === 'PENDING'
            ? 'warn'
            : 'neutral';
  return { texto: ESTADO[l.estado] ?? l.estado, tono };
}

export type ResumenLiquidaciones = {
  porPagar: number;
  abiertas: number;
  pagado: number;
  completadas: number;
  enContra: number;
  mismaMoneda: boolean;
  variasMonedas: boolean;
};

export function resumir(lista: readonly Liquidacion[]): ResumenLiquidaciones {
  const variasMonedas = lista.some((l) => l.mezclada);
  const mismaMoneda = !variasMonedas && lista.every((l) => l.moneda === 'MXN');
  // Solo lo que de verdad se paga: un saldo en contra no es «por pagar» ni un saldo aplicado es «pagado».
  const abiertas = lista.filter(
    (l) => (l.estado === 'PENDING' || l.estado === 'PROCESSING') && l.neto > 0
  );
  const hechas = lista.filter((l) => l.estado === 'COMPLETED' && l.neto > 0);
  const contra = lista.filter((l) => tipoDe(l) === 'contra');
  const suma = (xs: readonly Liquidacion[]) => xs.reduce((t, l) => t + l.neto, 0);
  return {
    porPagar: suma(abiertas),
    abiertas: abiertas.length,
    pagado: suma(hechas),
    completadas: hechas.length,
    enContra: Math.abs(suma(contra)),
    mismaMoneda,
    variasMonedas,
  };
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export function nombreMes(mes: number, anio: number): string {
  return `${MESES[mes - 1] ?? ''} ${anio}`;
}

/** «Diciembre 2026» de una liquidación (el mes del periodo, hora de México). */
export function mesDe(l: Liquidacion | undefined): string | null {
  const p = l?.desde ? partesDeClave(claveDiaMx(l.desde) ?? '') : null;
  if (!p) return null;
  const nombre = nombreMes(p.mes, p.anio);
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

/** «1 – 31 dic 2026». */
export function rangoDe(l: Liquidacion): string {
  const a = claveDiaMx(l.desde);
  const b = claveDiaMx(l.hasta);
  if (!a || !b) return '—';
  const pa = partesDeClave(a);
  const pb = partesDeClave(b);
  if (pa && pb && pa.mes === pb.mes && pa.anio === pb.anio) return `${pa.dia} – ${diaMesAnio(b)}`;
  return `${diaMes(a)} – ${diaMesAnio(b)}`;
}

/** Los últimos 12 meses ya cerrados, en hora de México (el API rechaza el mes en curso). */
export function mesesCerrados(
  ahora = new Date()
): { mes: number; anio: number; etiqueta: string }[] {
  const clave = claveDiaMx(ahora);
  const p = clave ? partesDeClave(clave) : null;
  let anio = p?.anio ?? ahora.getUTCFullYear();
  let mes = p?.mes ?? ahora.getUTCMonth() + 1;
  const lista: { mes: number; anio: number; etiqueta: string }[] = [];
  for (let i = 0; i < 12; i += 1) {
    mes -= 1;
    if (mes === 0) {
      mes = 12;
      anio -= 1;
    }
    lista.push({ mes, anio, etiqueta: nombreMes(mes, anio) });
  }
  return lista;
}

/** El mes que corre en México y el día en que ya se puede liquidar: «diciembre» y «1 de enero». */
export function mesEnCurso(ahora = new Date()): { nombre: string; desde: string } {
  const p = partesDeClave(claveDiaMx(ahora) ?? '');
  const mes = p?.mes ?? ahora.getUTCMonth() + 1;
  return { nombre: MESES[mes - 1]!, desde: `1 de ${MESES[mes % 12]!}` };
}

export type Generada = {
  periodo: string;
  netoDelPeriodo: number;
  saldoArrastrado: number;
  neto: number;
};

export function leerGenerada(raw: unknown): Generada | null {
  const f = rec(raw);
  const r = rec(f.summary);
  const netoDelPeriodo = numero(r.periodNet);
  const neto = numero(r.netAmount);
  if (netoDelPeriodo == null || neto == null) return null;
  return {
    periodo: texto(f.period) ?? '',
    netoDelPeriodo,
    saldoArrastrado: numero(r.carriedBalance) ?? 0,
    neto,
  };
}

/** La liquidación que se abre sola: la primera que se puede pagar. */
export function primeraPagable(lista: readonly Liquidacion[]): string | null {
  return lista.find(esPagable)?.id ?? null;
}
