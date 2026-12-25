// La ficha «en grande»: lo que cada sección calcula antes de pintar. Solo datos del API; si no alcanzan, la sección no
// sale. Funciones puras: se prueban sin red ni navegador.

import { disponibilidadDe, precioDe, vigentes } from '../inicio/datos.ts';
import { zonaDelEvento } from './zona.ts';
import type { EventoInicio } from '../inicio/tipos.ts';

export type ParadaGira = {
  clave: string;
  ciudad: string;
  recinto: string;
  href: string;
  iso: string;
  zona: string;
  /** Cuántas funciones tiene esa parada. */
  fechas: number;
  agotada: boolean;
  precio: number | null;
  moneda: string;
};

const plegar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Las otras paradas del artista, por fecha: una por serie y recinto (o por función suelta), sin las funciones que ya se
 * están viendo en la ficha (`ocultar`).
 */
export function otrasParadas(
  funciones: EventoInicio[],
  ocultar: ReadonlySet<string>,
  ahora: Date,
  max = 8
): ParadaGira[] {
  const grupos = new Map<string, EventoInicio[]>();
  for (const e of vigentes(funciones, ahora)) {
    if (ocultar.has(e.id)) continue;
    const clave = e.series?.id ? `${e.series.id}|${e.venue?.name ?? ''}` : e.id;
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(e);
    else grupos.set(clave, [e]);
  }
  return [...grupos.entries()].slice(0, max).map(([clave, grupo]) => {
    const libres = grupo.filter((e) => disponibilidadDe(e.offers)?.tipo !== 'agotado');
    const primero = libres[0] ?? grupo[0]!;
    const precios = libres.map(precioDe).filter((p): p is number => p !== null);
    return {
      clave,
      ciudad: primero.venue?.city?.trim() ?? '',
      recinto: primero.venue?.name?.trim() ?? '',
      href: `/events/${primero.slug}`,
      iso: primero.startsAt,
      zona: zonaDelEvento(primero),
      fechas: grupo.length,
      agotada: libres.length === 0,
      precio: precios.length ? Math.min(...precios) : null,
      moneda: primero.currency || 'MXN',
    };
  });
}

/**
 * «También te puede gustar»: primero el mismo género, sin las funciones de la ficha ni su mismo título, cada título una
 * sola vez. Con menos de `minimo`, no hay sección.
 */
export function parecidos(
  lista: EventoInicio[],
  actual: { titulo: string; genero?: string | null; ocultar: ReadonlySet<string> },
  ahora: Date,
  { minimo = 3, max = 10 } = {}
): EventoInicio[] | null {
  const vistos = new Set([plegar(actual.titulo)]);
  const unicos = vigentes(lista, ahora).filter((e) => {
    const t = plegar(e.title);
    if (actual.ocultar.has(e.id) || vistos.has(t)) return false;
    vistos.add(t);
    return disponibilidadDe(e.offers)?.tipo !== 'agotado';
  });
  const genero = plegar(actual.genero ?? '');
  const mismos = genero ? unicos.filter((e) => plegar(e.genre ?? '') === genero) : [];
  const elegidos = [...mismos, ...unicos.filter((e) => !mismos.includes(e))].slice(0, max);
  return elegidos.length >= minimo ? elegidos : null;
}

/** 90 → «1 h 30 min»; 120 → «2 h»; 45 → «45 min». */
export function duracionTexto(minutos: number | null | undefined): string | null {
  const m = Math.round(Number(minutos));
  if (!Number.isFinite(m) || m <= 0) return null;
  const horas = Math.floor(m / 60);
  const resto = m % 60;
  return [horas ? `${horas} h` : '', resto ? `${resto} min` : ''].filter(Boolean).join(' ');
}

export type Momento = { iso: string; etiqueta: string };

/** La tarde del show con las horas que se saben: puertas, inicio y fin aproximado. Con solo el inicio, no hay tabla. */
export function momentos(
  startsAt: string,
  doorsAt: string | null | undefined,
  durationMinutes: number | null | undefined
): Momento[] | null {
  const inicio = new Date(startsAt).getTime();
  const out: Momento[] = [];
  const puertas = doorsAt ? new Date(doorsAt).getTime() : Number.NaN;
  if (Number.isFinite(puertas) && puertas < inicio) {
    out.push({ iso: doorsAt!, etiqueta: 'Abren puertas' });
  }
  out.push({ iso: startsAt, etiqueta: 'Empieza' });
  const minutos = Number(durationMinutes);
  if (Number.isFinite(inicio) && Number.isFinite(minutos) && minutos > 0) {
    out.push({
      iso: new Date(inicio + minutos * 60_000).toISOString(),
      etiqueta: 'Termina (aprox.)',
    });
  }
  return out.length >= 2 ? out : null;
}

export type Pregunta = { p: string; r: string };

/** Preguntas de la ficha: solo lo que la tienda ya hace y lo que dice este evento. */
export function preguntasDe(e: {
  holdSeconds?: number | null;
  transferible: boolean;
  reembolsable: boolean;
  taquilla?: string | null;
}): Pregunta[] {
  const minutos = Math.round(Number(e.holdSeconds) / 60);
  return [
    {
      p: '¿Cómo recibo mis boletos?',
      r: 'Quedan en tu cuenta con un código QR: muéstralo en el celular o impreso desde el PDF. Cada código sirve una sola vez.',
    },
    {
      p: '¿Cómo pago?',
      r: 'Con Banorte: tarjeta, SPEI u OXXO, según lo que habilite el evento.',
    },
    {
      p: '¿Me apartan los lugares mientras pago?',
      r: `${minutos >= 1 ? `Sí, ${minutos} minutos.` : 'Sí, unos minutos.'} Si se agota el tiempo vuelven a quedar libres y hay que elegirlos otra vez.`,
    },
    {
      p: '¿Puedo pasar mi boleto a otra persona?',
      r: e.transferible ? 'Sí, desde tu cuenta.' : 'No: este boleto no se puede transferir.',
    },
    {
      p: '¿Qué pasa si se cancela o cambia la fecha?',
      r: `Si se cancela, se devuelve el 100 % por el mismo medio de pago. Si se reprograma, tu boleto sigue valiendo${e.reembolsable ? ' y puedes pedir la devolución dentro del plazo publicado' : ''}.`,
    },
    ...(e.taquilla?.trim()
      ? [{ p: '¿Hay taquilla en el recinto?', r: `Sí. Horario: ${e.taquilla.trim()}` }]
      : []),
  ];
}
