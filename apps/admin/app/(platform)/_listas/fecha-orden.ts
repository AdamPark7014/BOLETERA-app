import { claveDiaMx, diaMes, diaMesAnio, horaMx, partesMx } from './fechas';

/** «20 feb · 21:39»; con el año solo si no es el actual (hora de México). */
export function fechaOrden(valor: string | null | undefined, ahora: Date = new Date()): string {
  const p = partesMx(valor);
  const clave = claveDiaMx(valor);
  if (!p || !clave) return '—';
  const esteAnio = partesMx(ahora)?.anio;
  const dia = p.anio === esteAnio ? diaMes(clave) : diaMesAnio(clave);
  return `${dia} · ${horaMx(valor)}`;
}
