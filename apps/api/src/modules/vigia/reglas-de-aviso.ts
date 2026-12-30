import type { ErrorVisto } from './registro-de-errores';

/**
 * Qué merece un aviso a operación. Funciones puras: reciben lo ya medido y devuelven el aviso o nada.
 * Los avisos no llevan folios, correos ni mensajes de error: solo qué chequeo falló y cuántas veces.
 */

export type Aviso = {
  /** Identifica el problema para no repetir el mismo aviso cada 15 minutos. */
  clave: string;
  titulo: string;
  lineas: string[];
  /** Cuánto se calla este mismo aviso. */
  silencioSegundos: number;
};

export type ChequeoResumido = {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  count: number;
};

export const VENTANA_DE_ERRORES_MS = 10 * 60 * 1000;
export const UMBRAL_DE_ERRORES = 5;

/** Las pantallas hacen más ruido que el servidor (navegadores viejos, extensiones): umbral más alto. */
export const UMBRAL_DE_FALLAS_DE_PANTALLA = 20;

const SEIS_HORAS = 6 * 60 * 60;
const UNA_HORA = 60 * 60;

/**
 * Un chequeo de conciliación en `error` (cobro sin boleto, orden cerrada con dinero, devolución que no
 * cuadra…). La clave lleva los conteos: si el número cambia, se avisa de nuevo; si sigue igual, calla 6 h.
 */
export function avisoDeConciliacion(checks: ChequeoResumido[]): Aviso | null {
  const graves = checks
    .filter((c) => c.status === 'error' && c.count > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (graves.length === 0) return null;

  const porRevisar = checks.filter((c) => c.status === 'warn' && c.count > 0);
  const lineas = graves.map((c) => `${c.label}: ${c.count}`);
  if (porRevisar.length > 0) {
    lineas.push(
      `Además, por revisar: ${porRevisar.map((c) => `${c.label} (${c.count})`).join(', ')}`
    );
  }
  lineas.push('Detalle en el panel: Automatizaciones, sección Conciliación.');

  return {
    clave: `conciliacion:${graves.map((c) => `${c.id}=${c.count}`).join(',')}`,
    titulo:
      graves.length === 1
        ? 'Black Ticket: un chequeo de dinero o boletos falló'
        : `Black Ticket: ${graves.length} chequeos de dinero o boletos fallaron`,
    lineas,
    silencioSegundos: SEIS_HORAS,
  };
}

/** Varios errores inesperados seguidos: algo se rompió, no es un tropiezo aislado. */
export function avisoDeErrores(
  recientes: number,
  vistos: ErrorVisto[],
  umbral: number = UMBRAL_DE_ERRORES
): Aviso | null {
  if (recientes < umbral) return null;
  const lineas = vistos
    .slice(0, 5)
    .map((e) => `${e.veces} × ${e.nombre} en ${e.lugar} (${e.ruta})`);
  return {
    clave: 'errores-seguidos',
    titulo: `Black Ticket: ${recientes} errores del servidor en 10 minutos`,
    lineas,
    silencioSegundos: UNA_HORA,
  };
}

/** Muchas pantallas fallando a la vez en la tienda, el panel, la taquilla o las apps. */
export function avisoDeFallasDePantalla(
  recientes: number,
  vistos: ErrorVisto[],
  umbral: number = UMBRAL_DE_FALLAS_DE_PANTALLA
): Aviso | null {
  if (recientes < umbral) return null;
  const lineas = vistos
    .slice(0, 5)
    .map((e) => `${e.veces} × ${e.nombre} en ${e.lugar} (${e.ruta})`);
  lineas.push('Estas fallas las avisan las pantallas; no llevan mensajes ni datos de personas.');
  return {
    clave: 'fallas-de-pantalla',
    titulo: `Black Ticket: ${recientes} fallas en las pantallas en 10 minutos`,
    lineas,
    silencioSegundos: UNA_HORA,
  };
}
