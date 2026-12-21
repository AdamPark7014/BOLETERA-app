// Lógica pura de la lista de Eventos (sin React ni imports del panel: se prueba con `node --test`).
import { lista, numero, rec, texto } from '../../_listas/leer.ts';

const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;
const ZONA_DEFECTO = 'America/Mexico_City';

export type Evento = {
  id: string;
  slug: string;
  titulo: string;
  /** Estado del API: DRAFT, SCHEDULED, LIVE, COMPLETED, CANCELLED, RESCHEDULED. */
  estado: string;
  empieza: string;
  zona: string;
  genero: string | null;
  categoria: string | null;
  recinto: string | null;
  ciudad: string | null;
  capacidad: number;
  vendidas: number;
  /** Historial con cupo genérico de Palco4: solo se cuenta lo vendido. */
  cupoAbierto: boolean;
  soloSuites: boolean;
  imagen: string | null;
  artwork: unknown;
};

export function leerEvento(raw: unknown): Evento | null {
  const r = rec(raw);
  const id = texto(r.id);
  const empieza = texto(r.startsAt);
  if (!id || !empieza || Number.isNaN(Date.parse(empieza))) return null;
  const meta = rec(r.metadata);
  const sede = rec(r.venue);
  return {
    id,
    slug: texto(r.slug) ?? id,
    titulo: texto(r.title) ?? 'Evento sin título',
    estado: texto(r.status) ?? '—',
    empieza,
    zona: texto(r.timezone) ?? ZONA_DEFECTO,
    genero: texto(r.genre),
    categoria: texto(r.category),
    recinto: texto(sede.name),
    ciudad: texto(sede.city),
    capacidad: Math.max(0, numero(r.totalCapacity) ?? 0),
    vendidas: Math.max(0, numero(r.soldQuantity) ?? 0),
    cupoAbierto: meta.cupoAbierto === true,
    soloSuites: meta.soloSuites === true,
    imagen: texto(r.image),
    artwork: r.artwork ?? null,
  };
}

export function leerEventos(payload: unknown): Evento[] {
  return lista(payload).flatMap((x) => {
    const e = leerEvento(x);
    return e ? [e] : [];
  });
}

// ------------------------------------------------------------------ fecha del evento en su zona

function partes(valor: string | number | Date, zona: string) {
  const f = new Intl.DateTimeFormat('es-MX', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const out: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(valor))) out[p.type] = p.value;
  return out;
}

/** Día de calendario del evento en su zona, `AAAA-MM-DD`. */
export function claveDiaEn(valor: string | number | Date, zona: string = ZONA_DEFECTO): string {
  const p = partes(valor, zona);
  return `${p.year}-${p.month}-${p.day}`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Jue 25 feb» */
export function diaDelEvento(valor: string, zona: string = ZONA_DEFECTO): string {
  const clave = claveDiaEn(valor, zona);
  const [a, m, d] = clave.split('-').map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${mayuscula(DIAS[dow]!)} ${d} ${MESES[m - 1]}`;
}

/** «20:30 h» */
export function horaDelEvento(valor: string, zona: string = ZONA_DEFECTO): string {
  const p = partes(valor, zona);
  return `${p.hour}:${p.minute} h`;
}

/** Suma `n` días a una clave `AAAA-MM-DD`. */
export function sumarDiasClave(clave: string, n: number): string {
  const [a, m, d] = clave.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/** «Hoy», «Mañana» o null, según la clave del día de hoy. */
export function palabraDeDia(valor: string, zona: string, hoy: string): 'Hoy' | 'Mañana' | null {
  const clave = claveDiaEn(valor, zona);
  if (clave === hoy) return 'Hoy';
  if (clave === sumarDiasClave(hoy, 1)) return 'Mañana';
  return null;
}

// ------------------------------------------------------------------ pestañas

/** Un evento cuenta como pasado seis horas después de su inicio, para que el de hoy siga arriba mientras ocurre. */
export function esPasado(e: Evento, ahora: number): boolean {
  return e.estado === 'COMPLETED' || Date.parse(e.empieza) < ahora - 6 * HORA_MS;
}

export type Pestana = 'proximos' | 'pasados' | 'borradores';

export const PESTANAS: readonly Pestana[] = ['proximos', 'pasados', 'borradores'];

export function leerPestana(valor: string | null): Pestana {
  return PESTANAS.includes(valor as Pestana) ? (valor as Pestana) : 'proximos';
}

export type Clasificados = Record<Pestana, Evento[]>;

/** Próximos: del más cercano al más lejano. Pasados: del más reciente hacia atrás. Los borradores van aparte. */
export function clasificar(eventos: readonly Evento[], ahora: number): Clasificados {
  const porFecha = (a: Evento, b: Evento) => Date.parse(a.empieza) - Date.parse(b.empieza);
  return {
    borradores: eventos.filter((e) => e.estado === 'DRAFT').sort(porFecha),
    proximos: eventos.filter((e) => e.estado !== 'DRAFT' && !esPasado(e, ahora)).sort(porFecha),
    pasados: eventos
      .filter((e) => e.estado !== 'DRAFT' && esPasado(e, ahora))
      .sort((a, b) => porFecha(b, a)),
  };
}

// ------------------------------------------------------------------ ocupación y estado

export type Ocupacion = {
  vendidas: number;
  /** 0 cuando el cupo es abierto o no hay dato. */
  cupo: number;
  /** 0–100, o null sin cupo. */
  pct: number | null;
};

export function ocupacion(e: Evento): Ocupacion {
  const cupo = e.cupoAbierto ? 0 : e.capacidad;
  return {
    vendidas: e.vendidas,
    cupo,
    pct: cupo > 0 ? Math.min(100, (e.vendidas / cupo) * 100) : null,
  };
}

export type TonoEstado = 'ok' | 'warn' | 'bad' | 'muted';

export type EstadoVisible = {
  clave: string;
  palabra: string;
  tono: TonoEstado;
  /** Color de la barra de ocupación. */
  barra: 'tinta' | 'ambar' | 'verde';
};

/** Desde cuánto de ocupación un evento «agota lugares». */
export const ULTIMOS_LUGARES_PCT = 90;
/** Un evento a menos de estos días con ritmo crítico se marca «Vende lento». */
export const DIAS_VENDE_LENTO = 14;

/**
 * Lo que dice la lista de un evento. Mismas reglas de siempre —«Vende lento» solo si falta poco, «Abajo del ritmo»
 * si el ritmo no es sano— más «Últimos lugares» (90 % o más de lo vendido). `ritmo` viene del mismo cálculo del Tablero.
 */
export function estadoDe(
  e: Evento,
  ctx: {
    pestana: Pestana;
    ritmo?: string;
    ahora: number;
    etiqueta: (estado: string) => string;
  }
): EstadoVisible {
  const { pct } = ocupacion(e);
  const base = (
    clave: string,
    palabra: string,
    tono: TonoEstado,
    barra: EstadoVisible['barra'] = 'tinta'
  ) => ({
    clave,
    palabra,
    tono,
    barra,
  });
  if (e.estado === 'DRAFT') return base('borrador', 'Borrador', 'warn');
  if (e.estado === 'CANCELLED') return base('cancelado', 'Cancelado', 'bad');
  if (e.estado === 'RESCHEDULED') return base('reprogramado', 'Reprogramado', 'warn');
  if (ctx.pestana === 'pasados' || esPasado(e, ctx.ahora)) {
    return base('terminado', 'Terminado', 'muted');
  }
  if (e.estado === 'LIVE') return base('en-curso', 'En vivo', 'ok');
  if (e.estado === 'SCHEDULED') {
    if (pct != null && pct >= 100) return base('agotado', 'Agotado', 'ok', 'verde');
    if (pct != null && pct >= ULTIMOS_LUGARES_PCT)
      return base('ultimos', 'Últimos lugares', 'warn');
    const faltan = Date.parse(e.empieza) - ctx.ahora;
    if (ctx.ritmo === 'critical' && faltan < DIAS_VENDE_LENTO * DIA_MS) {
      return base('lento', 'Vende lento', 'warn', 'ambar');
    }
    if (ctx.ritmo && ctx.ritmo !== 'ok') return base('ritmo', 'Abajo del ritmo', 'warn', 'ambar');
    return base('en-venta', 'En venta', 'ok');
  }
  return base(`otro-${e.estado}`, ctx.etiqueta(e.estado), 'muted');
}

// ------------------------------------------------------------------ filtros

export type FiltrosEvento = { recinto: string; ciudad: string; estado: string; q: string };

export const SIN_FILTROS: FiltrosEvento = { recinto: '', ciudad: '', estado: '', q: '' };

const sinAcentos = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Recinto, ciudad y búsqueda (título, enlace, recinto, ciudad, género). El estado lo filtra quien ya lo calculó. */
export function coincide(e: Evento, f: FiltrosEvento, etiquetaEstado: string): boolean {
  if (f.recinto && e.recinto !== f.recinto) return false;
  if (f.ciudad && e.ciudad !== f.ciudad) return false;
  const aguja = sinAcentos(f.q.trim());
  if (!aguja) return true;
  return [e.titulo, e.slug, e.recinto ?? '', e.ciudad ?? '', e.genero ?? '', etiquetaEstado].some(
    (t) => sinAcentos(t).includes(aguja)
  );
}

/** Valores distintos, en orden alfabético (recintos o ciudades presentes). */
export function distintos(valores: readonly (string | null)[]): string[] {
  return [...new Set(valores.filter((v): v is string => !!v))].sort((a, b) =>
    a.localeCompare(b, 'es')
  );
}

// ------------------------------------------------------------------ próximas fechas

export type DiaTira = {
  clave: string;
  dia: number;
  esHoy: boolean;
  finDeSemana: boolean;
  /** Mes en mayúsculas si es el primer día de la tira o cambia el mes; si no, null. */
  mes: string | null;
  eventos: Evento[];
};

export type Tira = {
  dias: DiaTira[];
  /** Eventos dentro de la ventana. */
  enVentana: number;
  desde: string;
  hasta: string;
  despues: { cantidad: number; hasta: string } | null;
};

/** Los próximos `n` días (hoy incluido) con los eventos de cada uno, y cuántos quedan después. */
export function proximasFechas(proximos: readonly Evento[], hoy: string, n = 28): Tira {
  const dias: DiaTira[] = [];
  const porDia = new Map<string, Evento[]>();
  for (const e of proximos) {
    const k = claveDiaEn(e.empieza, e.zona);
    porDia.set(k, [...(porDia.get(k) ?? []), e]);
  }
  let enVentana = 0;
  for (let i = 0; i < n; i++) {
    const clave = sumarDiasClave(hoy, i);
    const [a, m, d] = clave.split('-').map(Number) as [number, number, number];
    const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
    const eventos = (porDia.get(clave) ?? []).sort(
      (x, y) => Date.parse(x.empieza) - Date.parse(y.empieza)
    );
    enVentana += eventos.length;
    dias.push({
      clave,
      dia: d,
      esHoy: i === 0,
      finDeSemana: dow === 0 || dow === 6,
      mes: i === 0 || d === 1 ? MESES[m - 1]!.toUpperCase() : null,
      eventos,
    });
  }
  const ultima = dias[dias.length - 1]!.clave;
  const despuesLista = proximos.filter((e) => claveDiaEn(e.empieza, e.zona) > ultima);
  const hastaClave = despuesLista.reduce((max, e) => {
    const k = claveDiaEn(e.empieza, e.zona);
    return k > max ? k : max;
  }, ultima);
  const [, mh, dh] = hastaClave.split('-').map(Number) as [number, number, number];
  return {
    dias,
    enVentana,
    desde: dias[0]!.clave,
    hasta: ultima,
    despues:
      despuesLista.length > 0
        ? { cantidad: despuesLista.length, hasta: `${dh} ${MESES[mh - 1]}` }
        : null,
  };
}

/** «20 feb» de una clave. */
export function diaMesDeClave(clave: string): string {
  const [, m, d] = clave.split('-').map(Number) as [number, number, number];
  return `${d} ${MESES[m - 1]}`;
}

// ------------------------------------------------------------------ paginación

export const POR_PAGINA = 12;

export function totalPaginas(total: number, tam: number = POR_PAGINA): number {
  return Math.max(1, Math.ceil(total / tam));
}

/** Página pedida llevada al rango válido. */
export function paginaValida(
  valor: string | number | null,
  total: number,
  tam: number = POR_PAGINA
): number {
  const n = Math.trunc(Number(valor));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, totalPaginas(total, tam)) : 1;
}

export function rango(
  pagina: number,
  total: number,
  tam: number = POR_PAGINA
): { desde: number; hasta: number } {
  if (total === 0) return { desde: 0, hasta: 0 };
  return { desde: (pagina - 1) * tam + 1, hasta: Math.min(pagina * tam, total) };
}

/** Números de página con huecos: `1 … 4 5 6 … 20`. */
export function ventanaPaginas(actual: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, total, actual - 1, actual, actual + 1]);
  if (actual <= 3) [2, 3, 4].forEach((n) => set.add(n));
  if (actual >= total - 2) [total - 1, total - 2, total - 3].forEach((n) => set.add(n));
  const orden = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  orden.forEach((n, i) => {
    if (i > 0 && n - orden[i - 1]! > 1) out.push('…');
    out.push(n);
  });
  return out;
}

/** «0 %» solo si de verdad no hay ventas; una venta mínima dice «<1 %» y casi lleno no se redondea a 100 %. */
export function pctTexto(pct: number | null, vendidas: number): string {
  if (pct == null) return '';
  if (pct >= 100) return '100 %';
  if (pct >= 99) return '99 %';
  if (pct < 1) return vendidas > 0 ? '<1 %' : '0 %';
  return `${Math.round(pct)} %`;
}
