// Fechas de la tienda con año y en la zona de la plataforma (igual que `@boletera/ui`). Sin imports.

const ZONA = 'America/Mexico_City';

const largo = new Intl.DateTimeFormat('es-MX', {
  timeZone: ZONA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const hora = new Intl.DateTimeFormat('es-MX', {
  timeZone: ZONA,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** «Sábado 2 de enero de 2027». Vacío si la fecha no es válida. */
export function fechaConAnio(valor: string | number | Date): string {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  const texto = largo.format(d).replace(',', '');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** «21:00» (24 h). */
export function horaCorta(valor: string | number | Date): string {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '' : hora.format(d);
}
