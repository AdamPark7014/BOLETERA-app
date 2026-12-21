// Fechas de las listas del panel (Eventos, Órdenes, Reportes) en hora de México.
// México usa UTC−6 todo el año (sin horario de verano desde 2022), igual que `mexico-time.ts` del API: aquí se
// resta ese corrimiento fijo y se lee con los métodos UTC, así el resultado no depende de la zona de la laptop
// ni del navegador. Módulo puro y sin imports, para probarlo con `node --test`.

export const MX_OFFSET_MS = 6 * 60 * 60 * 1000;

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;
const MESES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

export type PartesMx = {
  anio: number;
  /** 1 a 12 */
  mes: number;
  dia: number;
  /** 0 = domingo */
  diaSemana: number;
  hora: number;
  minuto: number;
};

function aFecha(valor: Date | string | number | null | undefined): Date | null {
  if (valor == null || valor === '') return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function partesMx(valor: Date | string | number | null | undefined): PartesMx | null {
  const d = aFecha(valor);
  if (!d) return null;
  const m = new Date(d.getTime() - MX_OFFSET_MS);
  return {
    anio: m.getUTCFullYear(),
    mes: m.getUTCMonth() + 1,
    dia: m.getUTCDate(),
    diaSemana: m.getUTCDay(),
    hora: m.getUTCHours(),
    minuto: m.getUTCMinutes(),
  };
}

const dos = (n: number) => String(n).padStart(2, '0');

/** Día de calendario de México como `AAAA-MM-DD` (la clave que usa el API en `sales-daily`). */
export function claveDiaMx(valor: Date | string | number | null | undefined): string | null {
  const p = partesMx(valor);
  return p ? `${p.anio}-${dos(p.mes)}-${dos(p.dia)}` : null;
}

/** `AAAA-MM-DD` a sus partes, sin pasar por zonas horarias. */
export function partesDeClave(
  clave: string
): { anio: number; mes: number; dia: number; diaSemana: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clave);
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const ref = new Date(Date.UTC(anio, mes - 1, dia));
  if (ref.getUTCMonth() !== mes - 1 || ref.getUTCDate() !== dia) return null;
  return { anio, mes, dia, diaSemana: ref.getUTCDay() };
}

/** «vie 19 feb» */
export function diaCorto(clave: string): string {
  const p = partesDeClave(clave);
  return p ? `${DIAS[p.diaSemana]} ${p.dia} ${MESES[p.mes - 1]}` : clave;
}

/** «vie 19» */
export function diaSemanaDia(clave: string): string {
  const p = partesDeClave(clave);
  return p ? `${DIAS[p.diaSemana]} ${p.dia}` : clave;
}

/** «19 feb» */
export function diaMes(clave: string): string {
  const p = partesDeClave(clave);
  return p ? `${p.dia} ${MESES[p.mes - 1]}` : clave;
}

/** «19 feb 2026» */
export function diaMesAnio(clave: string): string {
  const p = partesDeClave(clave);
  return p ? `${p.dia} ${MESES[p.mes - 1]} ${p.anio}` : clave;
}

/** Nombre corto del mes de una clave: «feb». */
export function mesCorto(clave: string): string {
  const p = partesDeClave(clave);
  return p ? MESES[p.mes - 1]! : '';
}

/** «21:40» */
export function horaMx(valor: Date | string | number | null | undefined): string {
  const p = partesMx(valor);
  return p ? `${dos(p.hora)}:${dos(p.minuto)}` : '—';
}

/** «jue 25 feb» */
export function fechaCortaMx(valor: Date | string | number | null | undefined): string {
  const clave = claveDiaMx(valor);
  return clave ? diaCorto(clave) : '—';
}

/** «jue 25 feb, 20:30 h» */
export function fechaHoraMx(valor: Date | string | number | null | undefined): string {
  const clave = claveDiaMx(valor);
  return clave ? `${diaCorto(clave)}, ${horaMx(valor)} h` : '—';
}

/** Suma `n` días a una clave `AAAA-MM-DD` (calendario, sin horas). */
export function sumarDias(clave: string, n: number): string {
  const p = partesDeClave(clave);
  if (!p) return clave;
  const d = new Date(Date.UTC(p.anio, p.mes - 1, p.dia + n));
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
}

/** Días de calendario entre dos claves (`hasta` − `desde`). */
export function diasEntre(desde: string, hasta: string): number {
  const a = partesDeClave(desde);
  const b = partesDeClave(hasta);
  if (!a || !b) return 0;
  return Math.round(
    (Date.UTC(b.anio, b.mes - 1, b.dia) - Date.UTC(a.anio, a.mes - 1, a.dia)) / 86_400_000
  );
}

/** Qué tan reciente es: «ahora», «hace 5 min», «hace 3 h», «ayer 21:40» o «jue 25 feb». */
export function haceCuanto(
  valor: Date | string | number | null | undefined,
  ahora: Date = new Date()
): string {
  const d = aFecha(valor);
  if (!d) return '—';
  const min = Math.round((ahora.getTime() - d.getTime()) / 60_000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  if (min < 60 * 6) return `hace ${Math.floor(min / 60)} h`;
  const hoy = claveDiaMx(ahora)!;
  const dia = claveDiaMx(d)!;
  const lejos = diasEntre(dia, hoy);
  if (lejos === 0) return `hoy ${horaMx(d)}`;
  if (lejos === 1) return `ayer ${horaMx(d)}`;
  return `${diaMes(dia)}, ${horaMx(d)}`;
}

/** Hora de México con segundos: «21:38:12» (línea de tiempo de una orden). */
export function horaSegMx(valor: Date | string | number | null | undefined): string {
  const d = aFecha(valor);
  const p = partesMx(valor);
  if (!d || !p) return '—';
  return `${dos(p.hora)}:${dos(p.minuto)}:${dos(d.getUTCSeconds())}`;
}
