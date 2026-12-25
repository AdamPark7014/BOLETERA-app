/** Direcciones, sesión del panel y eventos sobre los que corren las pruebas táctiles. */
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';

const sinBarra = (u: string) => u.replace(/\/+$/, '');

export const WEB_URL = sinBarra(process.env.WEB_URL || 'http://localhost:3040');
/** La tienda con `TIENDA_GRANDE=1`. CI levanta las dos a la vez; en local es la misma `WEB_URL`. */
export const WEB_GRANDE_URL = sinBarra(process.env.TACTIL_WEB_GRANDE_URL || WEB_URL);
export const ADMIN_URL = sinBarra(process.env.ADMIN_URL || 'http://localhost:3001');
export const API_URL = sinBarra(process.env.API_URL || 'http://127.0.0.1:4055/api/v1');
export const TAQUILLA_URL = sinBarra(process.env.TAQUILLA_URL || 'http://localhost:3002');

/** En CI los datos los pone `scripts/ci/tactil/fixture.ts`: ahí nada se salta. */
export const EXIGIR = process.env.TACTIL_EXIGIR === '1';

export type Par = { name: string; value: string };

/** Lo que el panel guarda en `localStorage` al entrar. Nunca se imprime ni se guarda en el repo. */
export function sesionPanel(): Par[] {
  const v = (process.env.TACTIL_SESION ?? '').trim();
  if (!v) {
    throw new Error(
      'Falta TACTIL_SESION: un JSON [{"name","value"}] o la ruta de un archivo con ese JSON.'
    );
  }
  let pares: Par[];
  try {
    pares = JSON.parse(v.startsWith('[') ? v : readFileSync(v, 'utf8')) as Par[];
  } catch {
    // Sin el mensaje original: podría arrastrar un pedazo del token.
    throw new Error('TACTIL_SESION no se pudo leer (ni como JSON ni como archivo con JSON).');
  }
  if (!pares.some((p) => p.name === 'boletera_token' && p.value)) {
    throw new Error('TACTIL_SESION no trae boletera_token.');
  }
  return pares;
}

export type ArchivoDeArte = { focal?: { x: number; y: number }; width: number; height: number };
export type Evento = {
  id: string;
  slug: string;
  offers: {
    id: string;
    allInPrice: number;
    isAvailable?: boolean;
    minPerOrder?: number | null;
  }[];
  seatMap?: unknown;
  artwork?: {
    focal?: { x: number; y: number };
    variants?: Record<string, { clean?: ArchivoDeArte } | undefined>;
  } | null;
};

export async function detalleDeEvento(
  request: APIRequestContext,
  slug: string
): Promise<Evento | null> {
  const r = await request.get(`${API_URL}/discovery/events/${encodeURIComponent(slug)}`);
  return r.ok() ? ((await r.json()) as Evento) : null;
}

/** El que usa la tienda para «recinto con vista 3D ya armada» (ver `components/tienda/recintos.ts`). */
export const SLUG_CON_RENDER =
  process.env.TACTIL_EVENTO_RENDER || 'daniel-boaventura-funcion-de-prueba';

let conPlano: string | null = null;

/** Un evento publicado con plano de asientos: el pedido, el de CI o el primero de la cartelera. */
export async function eventoConPlano(request: APIRequestContext): Promise<string> {
  if (conPlano) return conPlano;
  const pedido = process.env.TACTIL_EVENTO;
  if (pedido) {
    if ((await detalleDeEvento(request, pedido))?.seatMap) return (conPlano = pedido);
    throw new Error(`TACTIL_EVENTO=${pedido} no existe o no tiene plano de asientos.`);
  }
  if ((await detalleDeEvento(request, 'evento-de-prueba-tactil'))?.seatMap) {
    return (conPlano = 'evento-de-prueba-tactil');
  }
  const r = await request.get(`${API_URL}/discovery/events`);
  if (!r.ok()) throw new Error(`El API no dio la cartelera (${r.status()}) en ${API_URL}.`);
  const lista = (await r.json()) as Evento[];
  // El del recinto con render va al final: su botón de la ficha tiene su propia prueba.
  const orden = [
    ...lista.filter((e) => e.slug !== SLUG_CON_RENDER),
    ...lista.filter((e) => e.slug === SLUG_CON_RENDER),
  ];
  for (const e of orden) {
    if ((await detalleDeEvento(request, e.slug))?.seatMap) return (conPlano = e.slug);
  }
  throw new Error('Ningún evento de la cartelera tiene plano de asientos.');
}
