/** Formatos de las pantallas del panel nuevo: dinero y fechas en hora de México. */
import { formatTicketAmount } from '@boletera/ui';

export const dinero = (v: number) => formatTicketAmount(v);

const HORA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const horaCorta = (iso: string) => HORA.format(new Date(iso));

const CUANDO = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** «jue 25 feb · 20:30». */
export const cuando = (iso: string) =>
  CUANDO.format(new Date(iso)).replace(/\./g, '').replace(',', '').replace(',', ' ·');

/** «jue 25 feb · 20:30» en la zona del evento. */
export function cuandoEn(iso: string, zona: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat('es-MX', {
    timeZone: zona,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(d)
    .replace(/[.,]/g, '');
  const hora = new Intl.DateTimeFormat('es-MX', {
    timeZone: zona,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return `${dia} · ${hora}`;
}

const FECHA_LARGA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export const fechaLarga = (d: Date) => FECHA_LARGA.format(d);
