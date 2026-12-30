// Fechas del Inicio. Se calculan en una zona fija, nunca la del navegador, para que el servidor (UTC) y el navegador
// coincidan: la del evento (`zona`, la que manda la API) o, sin ella, la hora de México. «Hoy» siempre es el de México.

import { zonaValida } from '../tienda/zona.ts';

export const ZONA_HORARIA = 'America/Mexico_City';

const cache = new Map<string, Intl.DateTimeFormat>();
function formato(
  opciones: Intl.DateTimeFormatOptions,
  locale = 'es-MX',
  zona?: string | null
): Intl.DateTimeFormat {
  const timeZone = zonaValida(zona);
  const clave = `${locale}|${timeZone}|${JSON.stringify(opciones)}`;
  let f = cache.get(clave);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone, ...opciones });
    cache.set(clave, f);
  }
  return f;
}

const capital = (s: string) => (s ? s.charAt(0).toLocaleUpperCase('es-MX') + s.slice(1) : s);
const sinPunto = (s: string) => s.replace(/\./g, '').trim();

/** `AAAA-MM-DD` del día en México o, con `zona`, en la del evento. */
export function claveDia(valor: Date | string | number, zona?: string | null): string {
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  return formato({}, 'en-CA', zona).format(d);
}

/** Días de calendario entre dos claves `AAAA-MM-DD` (b - a). */
export function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  if (![ya, ma, da, yb, mb, db].every(Number.isFinite)) return 0;
  return Math.round((Date.UTC(yb!, mb! - 1, db!) - Date.UTC(ya!, ma! - 1, da!)) / 86_400_000);
}

export type PartesFecha = {
  clave: string;
  diaSem: string;
  diaSemLargo: string;
  dia: string;
  mes: string;
  mesLargo: string;
  anio: string;
  hora: string;
};

/** Piezas de una fecha en hora de México (o de la `zona` del evento): «Sáb», «27», «feb», «2027», «21:00». */
export function partesFecha(valor: Date | string | number, zona?: string | null): PartesFecha {
  const d = valor instanceof Date ? valor : new Date(valor);
  const vacio: PartesFecha = {
    clave: '',
    diaSem: '',
    diaSemLargo: '',
    dia: '',
    mes: '',
    mesLargo: '',
    anio: '',
    hora: '',
  };
  if (Number.isNaN(d.getTime())) return vacio;
  const get = (f: Intl.DateTimeFormat, tipo: string) =>
    f.formatToParts(d).find((p) => p.type === tipo)?.value ?? '';
  const corto = formato(
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
    'es-MX',
    zona
  );
  const largo = formato({ weekday: 'long', month: 'long' }, 'es-MX', zona);
  const reloj = formato({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'es-MX', zona);
  return {
    clave: claveDia(d, zona),
    diaSem: capital(sinPunto(get(corto, 'weekday'))),
    diaSemLargo: capital(get(largo, 'weekday')),
    dia: String(Number(get(corto, 'day'))),
    mes: sinPunto(get(corto, 'month')).toLocaleLowerCase('es-MX'),
    mesLargo: capital(get(largo, 'month')),
    anio: get(corto, 'year'),
    hora: `${get(reloj, 'hour')}:${get(reloj, 'minute')}`,
  };
}

/** «Hoy», «Mañana», «En 7 días», «En 3 semanas»; `null` si falta más de dos meses o ya pasó. */
export function cuandoEs(
  inicio: string,
  ahora: Date,
  t: {
    hoy: string;
    enDias: (n: number) => string;
    enSemanas: (n: number) => string;
  },
  zona?: string | null
): string | null {
  // «Hoy» es el día de México; el día del evento es el de su recinto.
  const dias = diasEntre(claveDia(ahora), claveDia(inicio, zona));
  if (dias < 0) return null;
  if (dias === 0) return t.hoy;
  if (dias <= 13) return t.enDias(dias);
  if (dias <= 60) return t.enSemanas(Math.round(dias / 7));
  return null;
}

/** Etiqueta corta de un día para los chips: «Jue 25». */
export function etiquetaDia(valor: Date | string | number, zona?: string | null): string {
  const p = partesFecha(valor, zona);
  return `${p.diaSem} ${p.dia}`;
}

/** El día de un cartel con su mes: «Lun 8 feb». «Hoy» va solo. */
export function diaConMes(f: { chip: string; mes: string; esHoy: boolean }): string {
  return f.esHoy ? f.chip : `${f.chip} ${f.mes}`;
}

const MONEDAS = new Map<string, Intl.NumberFormat>();

const ENTEROS = new Intl.NumberFormat('es-MX');

/** Cantidades con separador de miles: «6,492». */
export function numero(n: number): string {
  return ENTEROS.format(n);
}

/** Dinero siempre con centavos: «$1,674.00». */
export function dinero(monto: number, moneda = 'MXN'): string {
  let f = MONEDAS.get(moneda);
  if (!f) {
    try {
      f = new Intl.NumberFormat('es-MX', { style: 'currency', currency: moneda });
    } catch {
      f = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
    }
    MONEDAS.set(moneda, f);
  }
  return f.format(monto);
}
