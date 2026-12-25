// Lo que necesitan las páginas de artista y de recinto, sacado de las respuestas del API.

import { plegar, rango, tarjetaDe, type EventoApi, type Tarjeta } from './portada.ts';

export type Parada = {
  /** La primera función en ese recinto (de ahí salen el día, la hora y la compra). */
  primera: Tarjeta;
  funciones: number;
  /** «vie 12 feb» o «12 – 14 feb». */
  cuando: string;
  precio: number | null;
  estado: 'comprar' | 'preventa' | 'agotado';
};

/** Las funciones de un artista, una fila por recinto y en orden de fecha. Las pasadas y canceladas no salen. */
export function paradasDeArtista(eventos: EventoApi[], ahora: Date): Parada[] {
  const porLugar = new Map<string, Tarjeta[]>();
  [...eventos]
    .filter((e) => e.status !== 'CANCELLED' && Date.parse(e.startsAt) >= ahora.getTime())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .forEach((e) => {
      const t = tarjetaDe(e, ahora);
      const llave = `${plegar(t.recinto)}|${plegar(t.ciudad)}`;
      porLugar.set(llave, [...(porLugar.get(llave) ?? []), t]);
    });
  return [...porLugar.values()].map((l) => {
    const precios = l.flatMap((t) => (t.precio === null ? [] : [t.precio]));
    const primera = l.find((t) => !t.agotado) ?? l[0]!;
    return {
      primera,
      funciones: l.length,
      cuando: rango(
        l.map((t) => t.iso),
        l[0]!.zona
      ),
      precio: precios.length ? Math.min(...precios) : null,
      estado: l.every((t) => t.agotado)
        ? 'agotado'
        : l.every((t) => t.preventa || t.agotado)
          ? 'preventa'
          : 'comprar',
    };
  });
}

/** «Gira Cielo Abierto», si todos los eventos se llaman «Artista · lo mismo». */
export function nombreDeGira(artista: string, titulos: string[]): string {
  const sufijos = titulos.map((t) => {
    const [antes = '', ...resto] = t.split(/\s+·\s+/);
    return plegar(antes) === plegar(artista) ? resto.join(' · ') : '';
  });
  return sufijos.length && sufijos.every((s) => s && s === sufijos[0]) ? sufijos[0]! : '';
}

/** Artistas con fechas: primero los de su género y luego los de la misma categoría. */
export function parecidos<
  T extends { slug: string; genre?: string | null; upcomingCount?: number },
>(
  todos: T[],
  actual: { slug: string; genre?: string | null },
  generosDeLaCategoria: string[] = [],
  max = 10
): T[] {
  const mio = plegar(actual.genre ?? '');
  const afines = new Set(generosDeLaCategoria.map(plegar));
  const peso = (a: T) => {
    const g = plegar(a.genre ?? '');
    return mio && g === mio ? 0 : afines.has(g) ? 1 : 2;
  };
  return todos
    .filter((a) => a.slug !== actual.slug && (a.upcomingCount ?? 0) > 0 && peso(a) < 2)
    .sort((a, b) => peso(a) - peso(b) || (b.upcomingCount ?? 0) - (a.upcomingCount ?? 0))
    .slice(0, max);
}
