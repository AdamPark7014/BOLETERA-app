// Lógica pura de «Reventa · Pagos a vendedores». Sin React ni `@/`: se prueba con `node --test`.
// La API devuelve hasta 200 pagos por consulta y ya enmascara la CLABE; aquí solo se leen, se suman en centavos
// y se nombran.
import { centavos, importe, pesosDeCentavos } from '../../../_listas/dinero.ts';
import { fechaHoraMx } from '../../../_listas/fechas.ts';
import { lista, plural, rec, texto } from '../../../_listas/leer.ts';

/** Tope que devuelve la API por consulta: si se llega, se avisa que hay más. */
export const TOPE_PAGOS = 200;

export type Pago = {
  id: string;
  folio: string;
  evento: string;
  /** Lo que se le deposita al vendedor, en centavos. */
  centavos: number;
  moneda: string;
  pagado: boolean;
  /** CLABE enmascarada tal como la manda la API, o `null` si el vendedor aún no la captura. */
  clabe: string | null;
  referencia: string | null;
  pagadoEn: string | null;
  vendidoEn: string | null;
  vendedorId: string | null;
};

export function leerPago(raw: unknown): Pago | null {
  const p = rec(raw);
  const id = texto(p.id);
  const monto = importe(p.sellerPayout);
  if (!id || monto == null) return null;
  return {
    id,
    folio: texto(p.publicId) ?? id.slice(-8),
    evento: texto(rec(p.event).title) ?? 'Evento sin nombre',
    centavos: centavos(monto),
    moneda: texto(p.currency) ?? 'MXN',
    pagado: p.payoutStatus === 'PAID',
    clabe: texto(p.sellerClabe),
    referencia: texto(p.payoutReference),
    pagadoEn: texto(p.payoutPaidAt),
    vendidoEn: texto(p.completedAt),
    vendedorId: texto(p.sellerId),
  };
}

export function leerPagos(payload: unknown): Pago[] {
  return lista(payload).flatMap((r) => leerPago(r) ?? []);
}

/** «····3482»: solo las últimas cuatro cifras de la CLABE que ya viene enmascarada. */
export function clabeCorta(clabe: string | null): string {
  if (!clabe) return 'Sin CLABE';
  return `····${clabe.slice(-4)}`;
}

export type ResumenPagos = {
  /** Total por depositar en pesos, en centavos. */
  centavos: number;
  vendedores: number;
  pagos: number;
  /** Hay pendientes en otra moneda: el total solo cuenta pesos. */
  otraMoneda: boolean;
  /** La API llegó a su tope: puede haber más pendientes que los leídos. */
  alMenos: boolean;
};

export function resumirPendientes(pendientes: readonly Pago[]): ResumenPagos {
  const enPesos = pendientes.filter((p) => p.moneda === 'MXN');
  const vendedores = new Set(pendientes.map((p) => p.vendedorId ?? p.id));
  return {
    centavos: enPesos.reduce((suma, p) => suma + p.centavos, 0),
    vendedores: vendedores.size,
    pagos: pendientes.length,
    otraMoneda: enPesos.length !== pendientes.length,
    alMenos: pendientes.length >= TOPE_PAGOS,
  };
}

export function vendedoresTexto(n: number): string {
  return plural(n, 'vendedor', 'vendedores');
}

export type Vista = 'PENDING' | 'PAID' | 'ALL';

/** Pendientes y pagados juntos, lo más reciente primero. */
export function juntar(pendientes: readonly Pago[], pagados: readonly Pago[]): Pago[] {
  const reciente = (p: Pago) =>
    Date.parse(p.pagado ? (p.pagadoEn ?? p.vendidoEn ?? '') : (p.vendidoEn ?? '')) || 0;
  return [...pendientes, ...pagados].sort((a, b) => reciente(b) - reciente(a));
}

/** Lo que se ve bajo el nombre del evento: folio y cuándo se vendió. */
export function detallePago(p: Pago): string {
  return [p.folio, p.vendidoEn ? fechaHoraMx(p.vendidoEn) : null].filter(Boolean).join(' · ');
}

/** La referencia SPEI se pide siempre, sin espacios sobrantes y de hasta 120 caracteres (como la API). */
export function problemaDeReferencia(valor: string): string | null {
  const r = valor.trim();
  if (!r) return 'Escribe la referencia SPEI del depósito.';
  if (r.length > 120) return 'La referencia es muy larga (máximo 120 caracteres).';
  return null;
}

export function montoTexto(p: Pick<Pago, 'centavos' | 'moneda'>): string {
  const base = pesosDeCentavos(p.centavos);
  return p.moneda === 'MXN' ? base : `${base} ${p.moneda}`;
}
