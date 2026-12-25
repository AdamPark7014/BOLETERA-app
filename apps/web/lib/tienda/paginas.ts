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

/** Otros artistas del mismo género con fechas: es lo que el API permite decir de «parecidos». */
export function parecidos<
  T extends { slug: string; genre?: string | null; upcomingCount?: number },
>(todos: T[], actual: { slug: string; genre?: string | null }, max = 10): T[] {
  if (!actual.genre) return [];
  return todos
    .filter(
      (a) =>
        a.slug !== actual.slug &&
        (a.upcomingCount ?? 0) > 0 &&
        plegar(a.genre ?? '') === plegar(actual.genre!)
    )
    .sort((a, b) => (b.upcomingCount ?? 0) - (a.upcomingCount ?? 0))
    .slice(0, max);
}
