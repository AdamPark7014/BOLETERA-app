// Las opciones de «Cuándo» de los resultados: las que el API cuenta, o las de siempre sin número.

import { partesFecha } from '../inicio/fechas.ts';
import type { Cuenta } from './busqueda.ts';

export type Periodo = { key: string; from: string; to: string } & Cuenta;
export type OpcionCuando = {
  valor: string;
  texto: string;
  desde: string;
  hasta: string;
  cuantos?: number;
};

const NOMBRE: Record<string, string> = {
  hoy: 'Hoy',
  finde: 'Este fin de semana',
  semana: 'Esta semana',
};

/** Una opción por periodo con funciones; dos periodos con las mismas fechas se anuncian una vez. */
export function opcionesContadas(periodos: Periodo[]): OpcionCuando[] {
  const vistas = new Set<string>();
  const salida: OpcionCuando[] = [];
  for (const p of periodos) {
    const rango = `${p.from}|${p.to}`;
    const texto = p.key === 'mes' ? restoDelMes(p) : (NOMBRE[p.key] ?? nombreDeMes(p.key));
    if (p.count <= 0 || vistas.has(rango) || !texto) continue;
    vistas.add(rango);
    salida.push({ valor: p.key, texto, desde: p.from, hasta: p.to, cuantos: p.count });
  }
  return salida;
}

/** «Resto de diciembre»: del día de hoy al fin del mes, que puede ser menos que «Esta semana». */
function restoDelMes(p: Periodo): string {
  const mes = nombreDeMes(p.from.slice(0, 7)).split(' ')[0];
  return mes ? `Resto de ${mes.toLocaleLowerCase('es-MX')}` : '';
}

/** «Enero 2027» a partir de «2027-01». */
function nombreDeMes(clave: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(clave);
  if (!m) return '';
  const p = partesFecha(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1, 18)));
  return `${p.mesLargo} ${p.anio}`;
}
