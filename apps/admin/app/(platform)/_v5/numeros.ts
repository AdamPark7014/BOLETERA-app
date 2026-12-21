// Números del panel v5: un solo formato para cifras y porcentajes.
const ENTERO = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });
const COMPACTO = new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 });

/** «12,345». Sin dato, un guion largo. */
export function entero(valor: number | null | undefined): string {
  return typeof valor === 'number' && Number.isFinite(valor) ? ENTERO.format(valor) : '—';
}

/** Cifras de 8 dígitos o más caben en una tarjeta angosta como «12.5 M». */
export function compacto(valor: number | null | undefined): string {
  return typeof valor === 'number' && Number.isFinite(valor) ? COMPACTO.format(valor) : '—';
}

const FECHA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const HORA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DIA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric' });
const MES = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', month: 'short' });

const sinPunto = (t: string) => t.replace(/\./g, '').replace(/,/g, '');

/** «sáb 27 feb 2027 · 21:00 h», en hora de México. */
export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const parte = (tipo: string) =>
    sinPunto(FECHA.formatToParts(d).find((x) => x.type === tipo)?.value ?? '');
  return `${parte('weekday')} ${parte('day')} ${parte('month')} ${parte('year')} · ${HORA.format(d)} h`;
}

export function diaDelMes(iso: string): { dia: string; mes: string } {
  const d = new Date(iso);
  return { dia: DIA.format(d), mes: sinPunto(MES.format(d)) };
}

/** Días, horas, minutos y segundos que faltan; todo en cero si ya pasó. */
export function faltan(iso: string, ahora: number): { d: number; h: number; m: number; s: number } {
  const t = Math.max(0, Math.floor((new Date(iso).getTime() - ahora) / 1000));
  return {
    d: Math.floor(t / 86400),
    h: Math.floor((t % 86400) / 3600),
    m: Math.floor((t % 3600) / 60),
    s: t % 60,
  };
}
