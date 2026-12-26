/**
 * La imagen de una función en la caja (25-12-2026): el arte del propio evento por el mismo origen (`next.config` reenvía
 * `/media` al API) o, si no hay, un dibujo nuestro con sus iniciales. Nada se pide fuera: ni fotos de banco ni la
 * dirección que alguien haya pegado en el evento.
 */
import { matizDelEvento } from '../components/v5/venta-helpers.ts';

export interface EventoConArte {
  id: string;
  title: string;
  image?: string | null;
  artwork?: {
    eventHue?: number | null;
    variants?: { card?: { clean?: { jpg?: string } } };
  } | null;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/** La ruta en nuestro `/media`, o null si la imagen es de fuera. */
function propia(url: string | null | undefined): string | null {
  if (!url) return null;
  const ruta = url.startsWith(`${API_BASE}/media/`)
    ? url.slice(API_BASE.length)
    : url.replace(/^\/api\/v1(?=\/media\/)/, '');
  return /^\/media\/(art|posters)\//.test(ruta) && !ruta.includes('..') ? ruta : null;
}

/** Iniciales de la función sobre su color. Solo letras y números: el título no entra como marcado. */
export function dibujoDeFuncion(e: EventoConArte): string {
  const iniciales =
    e.title
      .split(/\s+/)
      .map((palabra) => palabra.match(/[\p{L}\p{N}]/u)?.[0] ?? '')
      .join('')
      .slice(0, 2)
      .toLocaleUpperCase('es-MX') || '·';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">' +
    `<rect width="48" height="48" fill="hsl(${matizDelEvento(e)} 42% 26%)"/>` +
    '<text x="24" y="25" fill="#fff" font-family="system-ui,sans-serif" font-size="18" font-weight="700" ' +
    `text-anchor="middle" dominant-baseline="middle">${iniciales}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** El recorte `card` del arte si llegó, o la imagen propia del evento; null si no hay ninguna nuestra. */
export function arteDeFuncion(e: EventoConArte): string | null {
  const recorte = propia(e.artwork?.variants?.card?.clean?.jpg);
  if (recorte) return recorte.includes('?') ? recorte : `${recorte}?w=320`;
  return propia(e.image);
}

export function cartelDe(e: EventoConArte): string {
  return arteDeFuncion(e) ?? dibujoDeFuncion(e);
}
