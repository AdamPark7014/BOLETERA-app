// Clientes del panel (v5): lectura del API `GET admin/customers/*` y las frases de cada segmento.
// Módulo puro (sin React) para probarlo con `node --test`. Los importes llegan en pesos con dos decimales.
import { claveDiaMx, diasEntre } from '../../_listas/fechas.ts';
import { numero, rec, texto } from '../../_listas/leer.ts';

export type PeriodoClientes = 30 | 90 | 365;
export const PERIODOS_CLIENTES: readonly { valor: PeriodoClientes; etiqueta: string }[] = [
  { valor: 30, etiqueta: '30 días' },
  { valor: 90, etiqueta: '90 días' },
  { valor: 365, etiqueta: '12 meses' },
];

export type ClaveSegmento = 'vip' | 'repeat' | 'new' | 'lapsing' | 'inactive';

/** Nombre, frase y color de cada segmento. El orden es el de la tarjeta «Segmentos». */
export const SEGMENTOS: Record<
  ClaveSegmento,
  { nombre: string; frase: string; tono: 'dark' | 'ok' | 'info' | 'warn' | 'neutral' }
> = {
  vip: { nombre: 'VIP', frase: 'Decil superior de gasto con compras repetidas', tono: 'dark' },
  repeat: { nombre: 'Recurrente', frase: 'Compró dos veces o más', tono: 'ok' },
  new: { nombre: 'Nuevo', frase: 'Primera compra en los últimos 3 meses', tono: 'info' },
  lapsing: {
    nombre: 'Sin comprar 3–6 meses',
    frase: 'Sin actividad reciente (90–180 días)',
    tono: 'warn',
  },
  inactive: { nombre: 'Inactivo', frase: 'Más de 6 meses sin comprar', tono: 'neutral' },
};
export const ORDEN_SEGMENTOS: readonly ClaveSegmento[] = [
  'vip',
  'repeat',
  'new',
  'lapsing',
  'inactive',
];

export type Cliente = {
  email: string;
  nombre: string;
  telefono: string | null;
  segmento: ClaveSegmento;
  riesgo: 'high' | 'medium' | null;
  ordenes: number;
  gasto: number;
  primera: string;
  ultima: string;
  canales: string[];
};

export type ResumenClientes = {
  dias: PeriodoClientes;
  truncado: boolean;
  clientes: number;
  activos: number;
  gastoPromedio: number;
  vuelven: number;
  podrianNoVolver: number;
  frecuentes: number;
  ordenes: number;
  gasto: number;
  ordenesDeMostrador: number;
  segmentos: { clave: ClaveSegmento; cantidad: number; monto: number }[];
  enRiesgo: Cliente[];
  mejores: Cliente[];
  listaDeEspera: number;
};

export type Cartera = { filas: Cliente[]; total: number; hayMas: boolean };

function esSegmento(v: unknown): v is ClaveSegmento {
  return typeof v === 'string' && v in SEGMENTOS;
}

export function leerCliente(raw: unknown): Cliente | null {
  const f = rec(raw);
  const email = texto(f.email);
  const segmento = f.segment;
  const ordenes = numero(f.orders);
  const gasto = numero(f.spend);
  const primera = texto(f.firstAt);
  const ultima = texto(f.lastAt);
  if (!email || !esSegmento(segmento) || ordenes == null || gasto == null || !primera || !ultima) {
    return null;
  }
  const riesgo = f.risk === 'high' || f.risk === 'medium' ? f.risk : null;
  return {
    email,
    nombre: texto(f.name) ?? email,
    telefono: texto(f.phone),
    segmento,
    riesgo,
    ordenes,
    gasto,
    primera,
    ultima,
    canales: Array.isArray(f.channels)
      ? f.channels.filter((c): c is string => typeof c === 'string')
      : [],
  };
}

function leerClientes(raw: unknown): Cliente[] {
  return Array.isArray(raw) ? raw.flatMap((c) => leerCliente(c) ?? []) : [];
}

export function leerResumen(raw: unknown): ResumenClientes | null {
  const r = rec(raw);
  const t = rec(r.totals);
  const dias = numero(rec(r.window).days);
  const clientes = numero(t.customers);
  if (clientes == null || (dias !== 30 && dias !== 90 && dias !== 365)) return null;
  const segmentos = (Array.isArray(r.segments) ? r.segments : []).flatMap((s) => {
    const f = rec(s);
    return esSegmento(f.key)
      ? [{ clave: f.key, cantidad: numero(f.count) ?? 0, monto: numero(f.amount) ?? 0 }]
      : [];
  });
  return {
    dias,
    truncado: r.truncated === true,
    clientes,
    activos: numero(t.active) ?? 0,
    gastoPromedio: numero(t.avgSpend) ?? 0,
    vuelven: numero(t.repeatRate) ?? 0,
    podrianNoVolver: numero(t.atRisk) ?? 0,
    frecuentes: numero(t.frequent) ?? 0,
    ordenes: numero(t.orders) ?? 0,
    gasto: numero(t.spend) ?? 0,
    ordenesDeMostrador: numero(t.anonymousOrders) ?? 0,
    segmentos,
    enRiesgo: leerClientes(r.atRisk),
    mejores: leerClientes(r.topBuyers),
    listaDeEspera: numero(r.waitlist) ?? 0,
  };
}

export function leerCartera(raw: unknown): Cartera | null {
  const r = rec(raw);
  if (!Array.isArray(r.data)) return null;
  return { filas: leerClientes(r.data), total: numero(r.total) ?? 0, hayMas: r.hasMore === true };
}

export type FichaCliente = {
  ordenesCompletadas: number;
  ordenesTotales: number;
  eventoFavorito: string | null;
};

export function leerFicha(raw: unknown): FichaCliente | null {
  const r = rec(raw);
  const completadas = numero(r.completedOrders);
  const totales = numero(r.totalOrders);
  if (completadas == null || totales == null) return null;
  return {
    ordenesCompletadas: completadas,
    ordenesTotales: totales,
    eventoFavorito: texto(r.favoriteEvent),
  };
}

/** «Hoy», «Ayer», «Hace 6 días», «Hace 4 meses», «Hace 2 años»: días de México. */
export function haceTiempo(iso: string, ahora: Date = new Date()): string {
  const dia = claveDiaMx(iso);
  const hoy = claveDiaMx(ahora);
  if (!dia || !hoy) return '—';
  const dias = diasEntre(dia, hoy);
  if (dias <= 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  if (dias < 30) return `Hace ${dias} días`;
  const meses = Math.floor(dias / 30);
  if (meses < 12) return meses === 1 ? 'Hace 1 mes' : `Hace ${meses} meses`;
  const anios = Math.floor(meses / 12);
  return anios === 1 ? 'Hace 1 año' : `Hace ${anios} años`;
}

/** Mismas palabras del resto del panel para el canal. */
export const CANAL: Record<string, string> = {
  WEB: 'Web',
  MOBILE: 'App',
  TAQUILLA: 'Taquilla',
  ADMIN: 'Administración',
  API: 'Socio por API',
  PROMOTER: 'Promotor',
  AFFILIATE: 'Afiliado',
  CORPORATE: 'Corporativo',
  RESALE: 'Reventa',
  COURTESY: 'Cortesía',
  INVITATION: 'Invitación',
  VIP: 'VIP',
};

export function canalesTexto(canales: readonly string[]): string {
  return canales.length ? canales.map((c) => CANAL[c] ?? c).join(', ') : '—';
}

/** Las tareas de la tarjeta «Qué hacer», salen de las cifras del API (nada se inventa). */
export type Tarea = {
  clave: string;
  prioridad: 'alta' | 'media' | 'baja';
  titulo: string;
  frase: string;
  segmento?: ClaveSegmento;
};

export function tareasDe(r: ResumenClientes): Tarea[] {
  const sin36 = r.segmentos.find((s) => s.clave === 'lapsing')?.cantidad ?? 0;
  const tareas: Tarea[] = [];
  const clientes = (n: number) =>
    `${n.toLocaleString('es-MX')} ${n === 1 ? 'cliente' : 'clientes'}`;
  if (sin36 > 0) {
    tareas.push({
      clave: 'reactivar',
      prioridad: 'alta',
      titulo: `Reactivar ${clientes(sin36)}`,
      frase: 'Compraron por última vez hace 3 a 6 meses.',
      segmento: 'lapsing',
    });
  }
  if (r.podrianNoVolver > 0) {
    tareas.push({
      clave: 'riesgo',
      prioridad: 'alta',
      titulo: `${clientes(r.podrianNoVolver)} ${r.podrianNoVolver === 1 ? 'podría' : 'podrían'} no volver`,
      frase: 'Ya habían comprado dos veces o más y llevan tiempo sin comprar.',
    });
  }
  if (r.listaDeEspera > 0) {
    tareas.push({
      clave: 'espera',
      prioridad: 'media',
      titulo: `${r.listaDeEspera.toLocaleString('es-MX')} ${r.listaDeEspera === 1 ? 'interesado' : 'interesados'} en lista de espera`,
      frase: 'Esperan que se liberen boletos.',
    });
  }
  if (r.frecuentes > 0) {
    tareas.push({
      clave: 'frecuentes',
      prioridad: 'baja',
      titulo: `${clientes(r.frecuentes)} ${r.frecuentes === 1 ? 'compra' : 'compran'} seguido`,
      frase: 'Tres compras o más.',
      segmento: 'repeat',
    });
  }
  return tareas;
}
