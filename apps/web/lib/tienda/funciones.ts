import { partesFecha } from '../inicio/fechas.ts';

const unir = (partes: string[]) =>
  partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : (partes[0] ?? '');

/**
 * Los días del evento en una línea: «12, 13 y 14 de febrero de 2027». Si cruzan de mes o son más de cuatro,
 * «Del 30 de enero al 2 de febrero de 2027».
 */
export function textoFechas(isos: string[], zona?: string | null): string {
  const dias = [...isos]
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
    .map((iso) => partesFecha(iso, zona))
    .filter((p) => p.dia)
    .map((p) => ({ ...p, mesLargo: p.mesLargo.toLowerCase() }));
  const unicos = dias.filter((p, i) => dias.findIndex((q) => q.clave === p.clave) === i);
  const primero = unicos[0];
  const ultimo = unicos.at(-1);
  if (!primero || !ultimo) return '';
  const mismoMes = primero.mesLargo === ultimo.mesLargo && primero.anio === ultimo.anio;
  if (mismoMes && unicos.length <= 4) {
    return `${unir(unicos.map((p) => p.dia))} de ${primero.mesLargo} de ${primero.anio}`;
  }
  const desde = `${primero.dia} de ${primero.mesLargo}${primero.anio === ultimo.anio ? '' : ` de ${primero.anio}`}`;
  return `Del ${desde} al ${ultimo.dia} de ${ultimo.mesLargo} de ${ultimo.anio}`;
}
