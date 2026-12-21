// Lógica pura de Abonos (pases de temporada). Sin React ni `@/`: las conversiones de zona horaria entran como
// funciones para poder probarlo con `node --test`. La regla de negocio vive en la API (`/season/org/:orgId`).
import { cuenta, importe, pesos } from '../../_listas/dinero.ts';
import { claveDiaMx, diaMes, diaMesAnio, sumarDias } from '../../_listas/fechas.ts';
import { lista, numero, rec, texto } from '../../_listas/leer.ts';

export const MONEDAS = [
  'MXN',
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'JPY',
  'CNY',
  'BRL',
  'INR',
  'AED',
  'CHF',
  'SGD',
  'HKD',
  'NZD',
] as const;

/** `inicio`: instante en que empieza la función (si la API lo manda); sirve para cotejarla con la vigencia del abono. */
export type Evento = { id: string; titulo: string; inicio?: string | null };

export type Abono = {
  id: string;
  nombre: string;
  clave: string | null;
  descripcion: string | null;
  temporada: string | null;
  desde: string | null;
  hasta: string | null;
  precio: number | null;
  moneda: string | null;
  cupo: number | null;
  vendidos: number | null;
  beneficios: string | null;
  activo: boolean;
  eventos: Evento[];
};

export type Borrador = {
  nombre: string;
  clave: string;
  descripcion: string;
  temporada: string;
  /** Hora local de México, «YYYY-MM-DDTHH:mm» (lo que lee un `datetime-local`). */
  desde: string;
  hasta: string;
  precio: string;
  moneda: string;
  cupo: number;
  beneficios: string;
  activo: boolean;
  eventos: string[];
};

export function leerEvento(raw: unknown): Evento | null {
  const e = rec(raw);
  const id = texto(e.id);
  const titulo = texto(e.title);
  if (!id || !titulo) return null;
  const inicio = texto(e.startsAt);
  return inicio ? { id, titulo, inicio } : { id, titulo };
}

export function leerEventos(payload: unknown): Evento[] {
  return lista(payload).flatMap((e) => leerEvento(e) ?? []);
}

function beneficiosTexto(valor: unknown): string | null {
  if (valor == null) return null;
  if (typeof valor === 'string') return valor;
  try {
    return JSON.stringify(valor);
  } catch {
    return null;
  }
}

export function leerAbono(raw: unknown): Abono | null {
  const a = rec(raw);
  const id = texto(a.id);
  const nombre = texto(a.name);
  if (!id || !nombre) return null;
  const eventos = Array.isArray(a.events)
    ? a.events.flatMap((x) => leerEvento(rec(x).event) ?? [])
    : [];
  return {
    id,
    nombre,
    clave: texto(a.slug),
    descripcion: texto(a.description),
    temporada: texto(a.seasonLabel),
    desde: texto(a.startsAt),
    hasta: texto(a.endsAt),
    precio: importe(a.price),
    moneda: texto(a.currency),
    cupo: numero(a.maxQuantity),
    vendidos: numero(a.soldQuantity),
    beneficios: beneficiosTexto(a.benefits),
    activo: a.active !== false,
    eventos,
  };
}

export function leerAbonos(payload: unknown): Abono[] {
  return (Array.isArray(payload) ? payload : []).flatMap((a) => leerAbono(a) ?? []);
}

export function borradorDe(a: Abono, aLocal: (iso: string) => string): Borrador {
  return {
    nombre: a.nombre,
    clave: a.clave ?? '',
    descripcion: a.descripcion ?? '',
    temporada: a.temporada ?? '',
    desde: a.desde ? aLocal(a.desde) : '',
    hasta: a.hasta ? aLocal(a.hasta) : '',
    precio: a.precio == null ? '' : String(a.precio),
    moneda: a.moneda ?? 'MXN',
    cupo: a.cupo ?? 0,
    beneficios: a.beneficios ?? '',
    activo: a.activo,
    eventos: a.eventos.map((e) => e.id),
  };
}

export function comparable(b: Borrador): string {
  return JSON.stringify({ ...b, eventos: [...b.eventos].sort() });
}

export function hayCambios(b: Borrador, base: Borrador): boolean {
  return comparable(b) !== comparable(base);
}

export function opcionesDeMoneda(actual: string): string[] {
  return actual && !(MONEDAS as readonly string[]).includes(actual)
    ? [actual, ...MONEDAS]
    : [...MONEDAS];
}

/** Precio con su moneda; los pesos van sin sufijo. Sin precio válido, un guion. */
export function precioTexto(valor: string | number | null, moneda: string | null): string {
  const n = importe(valor);
  if (n == null) return '—';
  if (moneda && moneda !== 'MXN') {
    return `${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${moneda}`;
  }
  return pesos(n);
}

export function vendidosTexto(a: Pick<Abono, 'vendidos' | 'cupo'>): string {
  const v = a.vendidos ?? 0;
  return a.cupo != null && a.cupo > 0
    ? `${cuenta(v)} de ${cuenta(a.cupo)} vendidos`
    : `${cuenta(v)} vendidos`;
}

/** Porcentaje vendido (0–100); sin cupo no hay barra que llenar. */
export function avanceAbono(a: Pick<Abono, 'vendidos' | 'cupo'>): number | null {
  if (a.cupo == null || a.cupo <= 0) return null;
  return Math.min(100, Math.round(((a.vendidos ?? 0) / a.cupo) * 100));
}

/** «1 mar – 30 nov 2027» en días de México. */
export function vigenciaTexto(a: Pick<Abono, 'desde' | 'hasta'>): string {
  const d = claveDiaMx(a.desde);
  const h = claveDiaMx(a.hasta);
  if (!d || !h) return '—';
  return `${diaMes(d)} – ${diaMesAnio(h)}`;
}

export function problemaDe(
  b: Borrador,
  aIso: (local: string) => string,
  /** Funciones que se conocen (con su inicio), para cotejar las elegidas con la vigencia. */
  conocidas: readonly Evento[] = []
): string | null {
  if (!b.nombre.trim()) return 'El nombre del abono no puede quedar vacío.';
  if (!b.clave.trim()) return 'La clave del abono no puede quedar vacía.';
  if (!b.temporada.trim()) return 'La temporada no puede quedar vacía.';
  if (!b.desde || !b.hasta) return 'El abono necesita inicio y fin.';
  try {
    if (Date.parse(aIso(b.hasta)) <= Date.parse(aIso(b.desde)))
      return 'El abono termina antes de empezar.';
  } catch {
    return 'La fecha del abono no se leyó.';
  }
  const fuera = funcionesFueraDeVigencia(b, aIso, conocidas);
  if (fuera.length > 0) {
    const nombres = fuera
      .slice(0, 2)
      .map((e) => `«${e.titulo}» (${diaMes(claveDiaMx(e.inicio) ?? '')})`)
      .join(' y ');
    return `${fuera.length === 1 ? 'La función' : 'Las funciones'} ${nombres}${fuera.length > 2 ? ' y otras' : ''} ${fuera.length === 1 ? 'queda' : 'quedan'} fuera de la vigencia del abono. Ajusta las fechas o quita ${fuera.length === 1 ? 'esa función' : 'esas funciones'}.`;
  }
  const precio = Number(b.precio);
  if (b.precio.trim() === '' || !Number.isFinite(precio) || precio < 0)
    return 'El precio del abono no es válido.';
  if (!b.moneda.trim()) return 'La moneda del abono no puede quedar vacía.';
  const beneficios = b.beneficios.trim();
  if (beneficios.startsWith('{') || beneficios.startsWith('[')) {
    try {
      JSON.parse(beneficios);
    } catch {
      return 'Los beneficios no son JSON válido.';
    }
  }
  return null;
}

/** Funciones elegidas cuyo inicio cae antes o después de la vigencia (solo se juzgan las que traen su inicio). */
export function funcionesFueraDeVigencia(
  b: Pick<Borrador, 'desde' | 'hasta' | 'eventos'>,
  aIso: (local: string) => string,
  conocidas: readonly Evento[]
): Evento[] {
  let desde: number;
  let hasta: number;
  try {
    desde = Date.parse(aIso(b.desde));
    hasta = Date.parse(aIso(b.hasta));
  } catch {
    return [];
  }
  if (!Number.isFinite(desde) || !Number.isFinite(hasta)) return [];
  const porId = new Map(conocidas.map((e) => [e.id, e]));
  return b.eventos.flatMap((id) => {
    const e = porId.get(id);
    const inicio = e?.inicio ? Date.parse(e.inicio) : NaN;
    return e && Number.isFinite(inicio) && (inicio < desde || inicio > hasta) ? [e] : [];
  });
}

/** Cuerpo del PATCH. Si no se pudo cargar la lista de funciones no se manda `eventIds` para no vaciarlas. */
export function cuerpoDeGuardado(
  b: Borrador,
  aIso: (local: string) => string,
  conEventos: boolean
): Record<string, unknown> {
  const cuerpo: Record<string, unknown> = {
    name: b.nombre.trim(),
    slug: b.clave.trim(),
    description: b.descripcion.trim() || null,
    seasonLabel: b.temporada.trim(),
    startsAt: aIso(b.desde),
    endsAt: aIso(b.hasta),
    price: Number(b.precio),
    currency: b.moneda,
    maxQuantity: b.cupo,
    benefits: b.beneficios.trim() || null,
    active: b.activo,
  };
  if (conEventos) cuerpo.eventIds = b.eventos;
  return cuerpo;
}

function mismosIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((id, i) => id === y[i]);
}

function titulos(
  ids: readonly string[],
  catalogo: readonly Evento[],
  respaldo: readonly Evento[]
): string {
  if (ids.length === 0) return 'Ninguno';
  return ids
    .map(
      (id) =>
        catalogo.find((e) => e.id === id)?.titulo ?? respaldo.find((e) => e.id === id)?.titulo ?? id
    )
    .join(' · ');
}

/** Qué cambió, en una línea para el aviso al guardar. `cuando` da el texto de una fecha local. */
export function descripcionDeCambios(
  antes: Borrador,
  despues: Borrador,
  catalogo: readonly Evento[],
  respaldo: readonly Evento[],
  cuando: (local: string) => string
): string {
  const lineas: string[] = [];
  const par = (etiqueta: string, de: string, a: string) => {
    if (de !== a) lineas.push(`${etiqueta}: ${de || '—'} → ${a || '—'}`);
  };
  par('Nombre del abono', antes.nombre, despues.nombre);
  par('Clave del abono', antes.clave, despues.clave);
  par('Descripción del abono', antes.descripcion, despues.descripcion);
  par('Temporada', antes.temporada, despues.temporada);
  par('Abono desde', cuando(antes.desde), cuando(despues.desde));
  par('Abono hasta', cuando(antes.hasta), cuando(despues.hasta));
  par(
    'Precio del abono',
    precioTexto(antes.precio, antes.moneda),
    precioTexto(despues.precio, despues.moneda)
  );
  par('Moneda del abono', antes.moneda, despues.moneda);
  if (antes.cupo !== despues.cupo)
    lineas.push(`Cupo del abono: ${cuenta(antes.cupo)} → ${cuenta(despues.cupo)}`);
  par('Beneficios', antes.beneficios, despues.beneficios);
  if (antes.activo !== despues.activo) {
    lineas.push(`Abono activo: ${antes.activo ? 'Sí' : 'No'} → ${despues.activo ? 'Sí' : 'No'}`);
  }
  if (!mismosIds(antes.eventos, despues.eventos)) {
    lineas.push(
      `Eventos del abono: ${titulos(antes.eventos, catalogo, respaldo)} → ${titulos(despues.eventos, catalogo, respaldo)}`
    );
  }
  return lineas.join(' · ');
}

// ------------------------------------------------------------------ alta

export type Alta = {
  nombre: string;
  temporada: string;
  precio: string;
  desde: string;
  hasta: string;
};

/** `YYYY-MM-DD` de hoy más `dias`, contado en el calendario de la plataforma (México), no en el del navegador. */
export function fechaEn(dias: number, hoy: Date = new Date()): string {
  return sumarDias(claveDiaMx(hoy) ?? '', dias);
}

export function altaVacia(hoy: Date = new Date()): Alta {
  return {
    nombre: '',
    temporada: '',
    precio: '',
    desde: fechaEn(0, hoy),
    hasta: fechaEn(365, hoy),
  };
}

export type ProblemasAlta = Partial<Record<keyof Alta, string>>;

export function problemasDeAlta(a: Alta): ProblemasAlta {
  const p: ProblemasAlta = {};
  if (a.nombre.trim().length < 3) p.nombre = 'Escribe el nombre del abono.';
  if (!a.temporada.trim()) p.temporada = 'Escribe la temporada, por ejemplo «2027».';
  const precio = Number(a.precio);
  if (!a.precio.trim() || !(precio > 0)) p.precio = 'Indica un precio mayor que cero.';
  if (!a.desde || !a.hasta || a.hasta < a.desde)
    p.hasta = 'La vigencia debe terminar después de empezar.';
  return p;
}

export function claveDe(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** `aIso` convierte «AAAA-MM-DDTHH:mm» de la zona de la plataforma al instante (el mismo que usa el guardado). */
export function cuerpoDeAlta(
  a: Alta,
  sufijo: string,
  aIso: (local: string) => string
): Record<string, unknown> {
  return {
    name: a.nombre.trim(),
    slug: `${claveDe(a.nombre)}-${sufijo}`,
    seasonLabel: a.temporada.trim(),
    price: Number(a.precio),
    startsAt: aIso(`${a.desde}T00:00:00`),
    endsAt: aIso(`${a.hasta}T23:59:59`),
  };
}
