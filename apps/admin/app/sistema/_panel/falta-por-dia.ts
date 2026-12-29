import type { EventNumbers } from '../../../lib/promoter-api';

const DIA_MX = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' });
const DIA = 86_400_000;

/**
 * Cuántos boletos al día faltan para llenar y cuántos se vendieron al día en los últimos siete (hoy incluido, hora de
 * México), y a cuántos llegaría a ese ritmo. `null` cuando ya no hay qué vender o la función ya empezó.
 */
export function faltaPorDia(
  n: Pick<EventNumbers, 'daily'> & {
    event: Pick<EventNumbers['event'], 'startsAt'>;
    totals: Pick<EventNumbers['totals'], 'available' | 'sold' | 'capacity'>;
  },
  ahora = Date.now()
): { dias: number; porDia: number; ritmo: number; llegas: number } | null {
  const empieza = Date.parse(n.event.startsAt);
  if (!Number.isFinite(empieza) || empieza <= ahora || n.totals.available <= 0) return null;
  const hoy = Date.parse(DIA_MX.format(ahora));
  const dias = Math.round((Date.parse(DIA_MX.format(empieza)) - hoy) / DIA);
  const desde = DIA_MX.format(ahora - 6 * DIA);
  const semana = n.daily.filter((d) => d.day >= desde).reduce((s, d) => s + d.tickets, 0);
  const ritmo = semana / 7;
  return {
    dias,
    porDia: Math.ceil(n.totals.available / Math.max(1, dias)),
    ritmo,
    llegas: Math.min(n.totals.capacity, Math.round(n.totals.sold + ritmo * Math.max(1, dias))),
  };
}
