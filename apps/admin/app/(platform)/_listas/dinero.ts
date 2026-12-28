// Dinero de las listas del panel. Siempre con centavos (regla del sistema v4: «moneda siempre con centavos»).
// Módulo puro y sin imports, para probarlo con `node --test`.

const MXN = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const ENTERO = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

/** Lee un importe que llega como número o como texto decimal del API («1234.50»). */
export function importe(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'string' && valor.trim() !== '') {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Centavos enteros: sumar centavos y no pesos evita que «0.1 + 0.2» ensucie un total. */
export function centavos(valor: unknown): number {
  const n = importe(valor);
  return n == null ? 0 : Math.round(n * 100);
}

/** «$12,122,912.32». Sin dato, un guion largo (nunca «$0.00» inventado). */
export function pesos(valor: unknown): string {
  const n = importe(valor);
  return n == null ? '—' : MXN.format(n);
}

/** Igual que `pesos` pero recibe centavos enteros. */
export function pesosDeCentavos(cent: number): string {
  return Number.isFinite(cent) ? MXN.format(cent / 100) : '—';
}

/** Para los ejes de la gráfica: «$0», «$900», «$12 mil», «$1.5 M», «$2 mil M». Sin centavos a propósito. */
export function pesosEje(valor: number): string {
  if (!Number.isFinite(valor) || valor <= 0) return '$0';
  const corto = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');
  if (valor >= 1_000_000_000) return `$${corto(valor / 1_000_000_000)} mil M`;
  if (valor >= 1_000_000) return `$${corto(valor / 1_000_000)} M`;
  if (valor >= 10_000) return `$${corto(valor / 1_000)} mil`;
  return `$${ENTERO.format(valor)}`;
}

/** «1,918» */
export function cuenta(valor: number | null | undefined): string {
  return valor == null || !Number.isFinite(valor) ? '—' : ENTERO.format(valor);
}

/**
 * Porcentajes enteros que sí suman 100 (resto mayor): redondear cada uno por su lado daba 99 o 101. Lo que pesa menos de
 * 1 % pero existe dice «<1%».
 */
export function porcentajesQueSuman(partes: readonly number[]): string[] {
  const total = partes.reduce((s, p) => s + Math.max(0, p), 0);
  if (!(total > 0)) return partes.map(() => '0%');
  const exactos = partes.map((p) => (Math.max(0, p) / total) * 100);
  const enteros = exactos.map(Math.floor);
  let faltan = 100 - enteros.reduce((s, n) => s + n, 0);
  const porResto = exactos
    .map((x, i) => ({ i, resto: x - Math.floor(x) }))
    .filter(({ i }) => exactos[i]! >= 1)
    .sort((a, b) => b.resto - a.resto);
  for (const { i } of porResto) {
    if (faltan <= 0) break;
    enteros[i]! += 1;
    faltan -= 1;
  }
  return exactos.map((x, i) => (x > 0 && x < 1 ? '<1%' : `${enteros[i]}%`));
}

/** Porcentaje legible: «<1%» cuando pesa poco pero existe, si no entero. */
export function porcentaje(parte: number, total: number): string {
  if (!(total > 0) || !(parte > 0)) return '0%';
  const p = (parte / total) * 100;
  return p < 1 ? '<1%' : `${Math.round(p)}%`;
}
