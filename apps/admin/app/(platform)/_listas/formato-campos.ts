import { diaMesAnio, partesDeClave } from './fechas.ts';

/** «3499» -> «3,499.00». Un valor que no es número se deja tal cual (lo que escribió la persona). */
export function importeTexto(valor: string): string {
  const limpio = valor.trim();
  if (limpio === '') return '';
  const n = Number(limpio);
  return Number.isFinite(n)
    ? n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : valor;
}

/** Solo dígitos y un punto decimal. */
export function importeLimpio(valor: string): string {
  const soloNumeros = valor.replace(/[^\d.]/g, '');
  const i = soloNumeros.indexOf('.');
  return i < 0
    ? soloNumeros
    : soloNumeros.slice(0, i + 1) + soloNumeros.slice(i + 1).replace(/\./g, '');
}

/** «2026-12-21T18:00» -> «21 dic 2026, 18:00 h». `AAAA-MM-DD` -> «21 dic 2026». */
export function fechaTexto(valor: string, conHora: boolean): string {
  const clave = valor.slice(0, 10);
  if (!partesDeClave(clave)) return 'Elegir fecha';
  const hora = conHora ? valor.slice(11, 16) : '';
  return `${diaMesAnio(clave)}${/^\d{2}:\d{2}$/.test(hora) ? `, ${hora} h` : ''}`;
}
