/**
 * Reglas de la pantalla del plano de apartados, sin React: qué se ve en cada butaca y qué se puede hacer con la
 * selección. Quién puede qué lo decide el API; aquí solo se pinta.
 */
import type { ApartadoPlano, BloqueoPlano, DatosPlano, GeometriaPlano } from './tipos';

/** `linea` y `taquilla` son apartados que vencen; `bloqueo` no vence; `proceso` = retenido sin apartado vigente. */
export type EstadoLugar =
  | 'libre'
  | 'vendido'
  | 'linea'
  | 'taquilla'
  | 'bloqueo'
  | 'proceso'
  | 'fuera';

export type Lugar = {
  id: string;
  seccionId: string;
  zona: string;
  fila: string;
  numero: string;
  x: number;
  y: number;
  estado: EstadoLugar;
  apartado?: ApartadoPlano;
  bloqueo?: BloqueoPlano;
};

export function lugaresDe(geometria: GeometriaPlano, datos: DatosPlano): Lugar[] {
  const estado = new Map<string, EstadoLugar>();
  for (const id of datos.seats.free) estado.set(id, 'libre');
  for (const id of datos.seats.sold) estado.set(id, 'vendido');
  for (const id of datos.seats.held) estado.set(id, 'proceso');
  for (const id of datos.seats.blocked) estado.set(id, 'bloqueo');
  const apartados = new Map<string, ApartadoPlano>();
  for (const a of datos.holds) if (a.seatId) apartados.set(a.seatId, a);
  const bloqueos = new Map<string, BloqueoPlano>();
  for (const b of datos.blocks) if (b.seatId) bloqueos.set(b.seatId, b);
  const zonas = new Map(geometria.secciones.map((s) => [s.id, s.nombre]));

  return geometria.butacas.map((b) => {
    let e = estado.get(b.id) ?? 'fuera';
    const apartado = e === 'vendido' || e === 'bloqueo' ? undefined : apartados.get(b.id);
    if (apartado) e = apartado.kind === 'online' ? 'linea' : 'taquilla';
    return {
      ...b,
      zona: zonas.get(b.seccionId) ?? '',
      estado: e,
      apartado,
      bloqueo: e === 'bloqueo' ? bloqueos.get(b.id) : undefined,
    };
  });
}

export function conteos(lugares: Lugar[]) {
  const c = { libre: 0, vendido: 0, linea: 0, taquilla: 0, bloqueo: 0 };
  for (const l of lugares) {
    if (l.estado === 'proceso') c.vendido += 1;
    else if (l.estado !== 'fuera') c[l.estado] += 1;
  }
  return c;
}

export type Resumen = {
  total: number;
  libres: Lugar[];
  vendidos: Lugar[];
  bloqueados: Lugar[];
  apartados: Lugar[];
  /** Apartados que este usuario puede soltar ya. */
  soltables: Lugar[];
  /** Con un pago en camino: nadie los suelta. */
  pagando: Lugar[];
};

export function resumir(lugares: Lugar[]): Resumen {
  const apartados = lugares.filter((l) => l.apartado);
  return {
    total: lugares.length,
    libres: lugares.filter((l) => l.estado === 'libre'),
    vendidos: lugares.filter((l) => l.estado === 'vendido' || l.estado === 'proceso'),
    bloqueados: lugares.filter((l) => l.estado === 'bloqueo'),
    apartados,
    soltables: apartados.filter((l) => l.apartado!.canRelease),
    pagando: apartados.filter((l) => l.apartado!.paying),
  };
}

export function quienEs(apartado: Pick<ApartadoPlano, 'kind' | 'who'>): string {
  if (apartado.kind === 'online') return 'Comprador en línea';
  const de =
    apartado.kind === 'admin'
      ? 'Administración'
      : apartado.kind === 'box'
        ? 'Taquilla'
        : 'Otro canal';
  return apartado.who ? `${de} · ${apartado.who}` : de;
}

/** De dónde salió: lo que aparta administración se hace en el panel, aunque el canal diga taquilla. */
export function canalDe(a: Pick<ApartadoPlano, 'kind' | 'channel'>): string {
  return a.kind === 'admin' ? 'Administración' : nombreCanal(a.channel);
}

/** «Web · Comprador en línea», «Taquilla · Rosa M.»: sin decir dos veces lo mismo. */
export function origenDe(a: Pick<ApartadoPlano, 'kind' | 'channel' | 'who'>): string {
  return a.kind === 'online' ? `${canalDe(a)} · ${quienEs(a)}` : quienEs(a);
}

function nombreCanal(channel: string): string {
  const nombres: Record<string, string> = {
    WEB: 'Web',
    MOBILE: 'App',
    TAQUILLA: 'Taquilla',
    PHONE: 'Teléfono',
    API: 'Integración',
    PROMOTER: 'Promotor',
  };
  return nombres[channel] ?? channel;
}

const CATEGORIAS: Record<string, string> = {
  CORTESIA: 'Cortesía',
  PRENSA: 'Prensa',
  PRODUCCION: 'Producción',
  INCIDENCIA: 'Incidencia',
  FRAUDE: 'Fraude',
  TECNICO: 'Técnico',
  OTRO: 'Otro',
};
export const nombreCategoria = (c: string) => CATEGORIAS[c] ?? c;
/** Cortesía, prensa y producción no vencen: solo se bloquean, nunca se apartan con reloj. */
export const MOTIVOS_APARTAR = ['INCIDENCIA', 'TECNICO', 'FRAUDE', 'OTRO'];
export const MOTIVOS_BLOQUEAR = ['CORTESIA', 'PRENSA', 'PRODUCCION', 'TECNICO', 'FRAUDE', 'OTRO'];
export const LETRAS_MOTIVO = 8;

/** «4:12», «1 h 05 min». `falta` en milisegundos. */
export function reloj(falta: number): string {
  const s = Math.max(0, Math.floor(falta / 1000));
  if (s >= 3600)
    return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** «19 a 22», «17 y 18», «3, 5 y 9». */
export function numeros(lista: string[]): string {
  const n = [...lista].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const corridos = n.length > 2 && n.every((v, i) => i === 0 || Number(v) === Number(n[i - 1]) + 1);
  if (corridos) return `${n[0]} a ${n[n.length - 1]}`;
  if (n.length < 2) return n.join('');
  return `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`;
}

/** «VIP C 19 a 22» (o «filas C y D» si son varias). */
export function ubicacion(lugares: Lugar[]): string {
  if (!lugares.length) return '';
  const zonas = [...new Set(lugares.map((l) => l.zona))];
  const filas = [...new Set(lugares.map((l) => l.fila))].sort();
  const zona = zonas.length > 1 ? zonas.join(' y ') : zonas[0];
  if (filas.length === 1) {
    return [zona, filas[0], numeros(lugares.map((l) => l.numero))].filter(Boolean).join(' ');
  }
  const cuales = filas.length > 3 ? `${filas.length} filas` : `filas ${numeros(filas)}`;
  return [zona, cuales].filter(Boolean).join(' · ');
}

export type GrupoApartado = {
  clave: string;
  apartado: ApartadoPlano;
  lugares: Lugar[];
};

/** Los lugares que se apartaron juntos (misma llamada: misma hora de vencimiento, mismo dueño), por vencer primero. */
export function grupos(lugares: Lugar[]): GrupoApartado[] {
  const mapa = new Map<string, GrupoApartado>();
  for (const l of lugares) {
    const a = l.apartado;
    if (!a) continue;
    const clave = `${a.expiresAt}|${a.kind}|${a.who ?? ''}|${a.channel}`;
    const g = mapa.get(clave);
    if (g) g.lugares.push(l);
    else mapa.set(clave, { clave, apartado: a, lugares: [l] });
  }
  return [...mapa.values()].sort((p, q) =>
    p.apartado.expiresAt.localeCompare(q.apartado.expiresAt)
  );
}
