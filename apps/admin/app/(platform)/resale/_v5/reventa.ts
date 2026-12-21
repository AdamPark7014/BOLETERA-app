// Lógica pura de Reventa (anuncios del mercado secundario). Sin React ni `@/`: se prueba con `node --test`.
// Todas las cifras llegan calculadas por la API (`GET /admin/resale/listings`); aquí solo se leen y se nombran.
import { fechaHoraMx } from '../../_listas/fechas.ts';
import { importe } from '../../_listas/dinero.ts';
import { lista, numero, plural, rec, texto } from '../../_listas/leer.ts';

export type EstadoAnuncio = 'ACTIVE' | 'SOLD' | 'CANCELLED' | 'EXPIRED' | 'DELISTED';

export const ESTADOS: readonly EstadoAnuncio[] = [
  'ACTIVE',
  'SOLD',
  'CANCELLED',
  'EXPIRED',
  'DELISTED',
];

const NOMBRE: Record<EstadoAnuncio, string> = {
  ACTIVE: 'Activo',
  SOLD: 'Vendido',
  CANCELLED: 'Cancelado',
  EXPIRED: 'Expirado',
  DELISTED: 'Retirado',
};

export function estadoTexto(estado: string): string {
  return NOMBRE[estado as EstadoAnuncio] ?? estado;
}

/** Tono de la etiqueta: activo en verde, vendido en dorado, lo demás apagado. */
export function tonoEstado(estado: string): 'ok' | 'gold' | 'neutral' {
  if (estado === 'ACTIVE') return 'ok';
  if (estado === 'SOLD') return 'gold';
  return 'neutral';
}

export type Anuncio = {
  id: string;
  estado: string;
  pedido: number;
  original: number | null;
  /** Porcentaje sobre el original (14.3 = 14.3 % más caro); `null` si no hay precio original. */
  sobreprecio: number | null;
  moneda: string;
  ofertas: number;
  publicadoEn: string | null;
  evento: { id: string; titulo: string };
  zona: string;
  seccion: string | null;
  fila: string | null;
  asiento: string | null;
};

export type Totales = {
  listados: number;
  activos: number;
  vendidos: number;
  cancelados: number;
  expirados: number;
  retirados: number;
  sobreprecioAlto: number;
  ofertasRecibidas: number;
};

export type Reventa = {
  umbral: number;
  totales: Totales;
  /** Renglones que cumplen el filtro (puede ser más que los que se traen). */
  coinciden: number;
  /** La API recortó la lectura: las cifras ya no cubren todo. */
  recortado: boolean;
  anuncios: Anuncio[];
};

export function leerAnuncio(raw: unknown): Anuncio | null {
  const a = rec(raw);
  const id = texto(a.id);
  const pedido = importe(a.askingPrice);
  if (!id || pedido == null) return null;
  const evento = rec(a.event);
  return {
    id,
    estado: texto(a.status) ?? 'ACTIVE',
    pedido,
    original: importe(a.originalPrice),
    sobreprecio: numero(a.markupPercent),
    moneda: texto(a.currency) ?? 'MXN',
    ofertas: numero(a.offers) ?? 0,
    publicadoEn: texto(a.listedAt),
    evento: { id: texto(evento.id) ?? '', titulo: texto(evento.title) ?? 'Evento sin nombre' },
    zona: texto(a.zone) ?? '',
    seccion: texto(a.section),
    fila: texto(a.row),
    asiento: texto(a.seat),
  };
}

export function leerReventa(payload: unknown): Reventa {
  const p = rec(payload);
  const t = rec(p.totals);
  return {
    umbral: numero(p.thresholdPercent) ?? 20,
    totales: {
      listados: numero(t.listed) ?? 0,
      activos: numero(t.active) ?? 0,
      vendidos: numero(t.sold) ?? 0,
      cancelados: numero(t.cancelled) ?? 0,
      expirados: numero(t.expired) ?? 0,
      retirados: numero(t.delisted) ?? 0,
      sobreprecioAlto: numero(t.highMarkup) ?? 0,
      ofertasRecibidas: numero(t.offersReceived) ?? 0,
    },
    coinciden: numero(p.matching) ?? 0,
    recortado: p.truncated === true,
    anuncios: lista(p.rows).flatMap((r) => leerAnuncio(r) ?? []),
  };
}

export function conteoDe(t: Totales, estado: EstadoAnuncio): number {
  switch (estado) {
    case 'ACTIVE':
      return t.activos;
    case 'SOLD':
      return t.vendidos;
    case 'CANCELLED':
      return t.cancelados;
    case 'EXPIRED':
      return t.expirados;
    case 'DELISTED':
      return t.retirados;
  }
}

/** Pestañas: «Todos» y solo los estados que existen, de más a menos anuncios. */
export function pestanas(t: Totales): { value: string; label: string }[] {
  const presentes = ESTADOS.filter((e) => conteoDe(t, e) > 0).sort(
    (a, b) => conteoDe(t, b) - conteoDe(t, a)
  );
  return [
    { value: 'ALL', label: 'Todos' },
    ...presentes.map((e) => ({ value: e, label: `${estadoTexto(e)} · ${conteoDe(t, e)}` })),
  ];
}

export function esAlto(a: Pick<Anuncio, 'estado' | 'sobreprecio'>, umbral: number): boolean {
  return a.estado === 'ACTIVE' && a.sobreprecio !== null && a.sobreprecio > umbral;
}

/** «+56 %», «0 %», «-7 %»; sin precio original, un guion. */
export function sobreprecioTexto(valor: number | null): string {
  if (valor === null) return '—';
  const r = Math.round(valor);
  return `${r > 0 ? '+' : ''}${r} %`;
}

export function ofertasTexto(n: number): string {
  return n > 0 ? plural(n, 'oferta') : '—';
}

/** «Balcón · Fila C · Asiento 12 · 18 feb, 21:14». Nunca lleva el código del boleto: abre la puerta. */
export function detalleAnuncio(a: Anuncio): string {
  const lugar = [
    a.zona || a.seccion,
    a.fila ? `Fila ${a.fila}` : null,
    a.asiento ? `Asiento ${a.asiento}` : null,
  ];
  const cuando = a.publicadoEn ? fechaHoraMx(a.publicadoEn) : null;
  return [...lugar, cuando].filter((x): x is string => Boolean(x)).join(' · ');
}

/** Si todos los anuncios con alerta son de un mismo evento, su id; si no, `null`. */
export function eventoDeAlertas(anuncios: readonly Anuncio[], umbral: number): string | null {
  const ids = new Set(anuncios.filter((a) => esAlto(a, umbral)).map((a) => a.evento.id));
  return ids.size === 1 ? [...ids][0] || null : null;
}

export function avisoSobreprecio(n: number, umbral: number): string {
  return `${n === 1 ? 'Un anuncio pide' : `${n} anuncios piden`} más de ${umbral} % sobre el original.`;
}
