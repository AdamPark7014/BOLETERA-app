// Lectura tolerante de lo que devuelve la API: nada revienta si falta un campo.

export type Registro = Record<string, unknown>;

export function rec(valor: unknown): Registro {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Registro) : {};
}

export function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

/** Número de un número o de un Decimal que llegó como texto («1740.96»). */
export function numero(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'string' && valor.trim() !== '') {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Lista de un arreglo suelto o de un sobre `{ data | items }`. */
export function lista(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const caja = rec(payload);
  const dentro = [caja.data, caja.items, caja.rows].find(Array.isArray);
  return (dentro as unknown[] | undefined) ?? [];
}

/** Plural simple en español: `plural(3, 'reembolso')` → «3 reembolsos». */
export function plural(n: number, singular: string, pluralForma?: string): string {
  return `${n.toLocaleString('es-MX')} ${n === 1 ? singular : (pluralForma ?? `${singular}s`)}`;
}
