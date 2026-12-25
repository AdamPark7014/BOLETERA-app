// Las opciones de «Fecha» del buscador y de los filtros, con los días de México.

import { claveDia, partesFecha } from '../../lib/inicio/fechas.ts';
import type { OpcionFecha } from './Buscador';

export function opcionesDeFecha(ahora: Date): OpcionFecha[] {
  const hoy = claveDia(ahora);
  const [a = 0, m = 1, d = 1] = hoy.split('-').map(Number);
  const dia = (mas: number) => new Date(Date.UTC(a, m - 1, d + mas)).toISOString().slice(0, 10);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  const sabado = semana === 0 ? -1 : 6 - semana;
  const meses = [1, 2, 3].map((k) => {
    const primero = new Date(Date.UTC(a, m - 1 + k, 1, 18));
    const p = partesFecha(primero);
    const clave = primero.toISOString().slice(0, 7);
    const ultimo = new Date(Date.UTC(a, m + k, 0)).toISOString().slice(0, 10);
    return { valor: clave, texto: `${p.mesLargo} ${p.anio}`, desde: `${clave}-01`, hasta: ultimo };
  });
  return [
    {
      valor: 'finde',
      texto: 'Este fin de semana',
      desde: dia(Math.max(0, sabado)),
      hasta: dia(sabado + 1),
    },
    { valor: 'semana', texto: 'Esta semana', desde: hoy, hasta: dia(6) },
    ...meses,
  ];
}
