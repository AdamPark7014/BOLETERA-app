// Fechas de la tienda con año, en la zona del evento (la que manda la API) o, sin ella, la de la plataforma.

import { zonaValida } from './zona.ts';

const cache = new Map<string, Intl.DateTimeFormat>();

function formato(zona: string | null | undefined, tipo: 'largo' | 'hora'): Intl.DateTimeFormat {
  const timeZone = zonaValida(zona);
  const clave = `${tipo}|${timeZone}`;
  let f = cache.get(clave);
  if (!f) {
    f =
      tipo === 'largo'
        ? new Intl.DateTimeFormat('es-MX', {
            timeZone,
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
        : new Intl.DateTimeFormat('es-MX', {
            timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          });
    cache.set(clave, f);
  }
  return f;
}

/** «Sábado 2 de enero de 2027». Vacío si la fecha no es válida. */
export function fechaConAnio(valor: string | number | Date, zona?: string | null): string {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  const texto = formato(zona, 'largo').format(d).replace(',', '');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** «21:00» (24 h). */
export function horaCorta(valor: string | number | Date, zona?: string | null): string {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '' : formato(zona, 'hora').format(d);
}
