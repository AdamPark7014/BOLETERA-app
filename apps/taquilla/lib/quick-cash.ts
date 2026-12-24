// Montos rápidos de efectivo, sin dependencias para poder probarlos con node --test.

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Accesos rápidos de efectivo: el importe exacto y los montos que un cliente da de verdad con billetes (24-12). Para cada
 * billete de $20 a $1,000 se toma el siguiente múltiplo arriba del total, solo si el total no se paga ya justo con ese
 * billete: $4,900 sugiere $5,000 (cinco de mil) y no $5,500 ni $6,500, que nadie entrega. Solo es la lista de botones:
 * el cálculo del cambio no cambia.
 */
export function quickCashOptions(total: number): number[] {
  const amount = round2(total);
  if (!(amount > 0)) return [];
  const candidates = new Set<number>([amount]);
  for (const bill of [20, 50, 100, 200, 500, 1000]) {
    const m = Math.ceil(amount / bill) * bill;
    if (m > amount) candidates.add(m);
  }
  // Un billete grande solo, cuando alcanza: $500 para $380, $1,000 para $740.
  for (const bill of [200, 500, 1000]) if (bill > amount) candidates.add(bill);
  return [...candidates].sort((a, b) => a - b).slice(0, 6);
}
