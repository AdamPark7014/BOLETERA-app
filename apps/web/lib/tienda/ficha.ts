// Cuentas de la ficha del evento: cuántos lugares libres hay en cada zona y en todo el recinto.
// Solo lee lo que el API ya manda (`remainingQuantity`, `totalQuantity`, precios); no calcula dinero.
// Sin imports: se prueba con node --test.

export type OfertaLite = {
  id: string;
  basePrice: string | number;
  allInPrice?: number | null;
  remainingQuantity?: number | null;
  totalQuantity?: number | null;
  isAvailable?: boolean;
};

/** Precio final (cargos e IVA incluidos) de una oferta; el de lista si el API no trae el final. */
export function precioFinal(o: Pick<OfertaLite, 'basePrice' | 'allInPrice'>): number {
  const v = Number(o.allInPrice ?? o.basePrice);
  return Number.isFinite(v) ? v : 0;
}

type ConCupo = {
  remainingQuantity?: number | null;
  totalQuantity?: number | null;
  isAvailable?: boolean | null;
};

const agotada = (o: ConCupo) => o.isAvailable === false || o.remainingQuantity === 0;

export type ResumenGrupo = {
  /** La oferta más barata del grupo: es la que se anuncia. */
  mejor: OfertaLite;
  desde: number;
  /** Las secciones del grupo no cuestan lo mismo: se muestra «desde». */
  variosPrecios: boolean;
  libres: number | null;
  total: number | null;
  /** Porcentaje de lugares libres (0 a 100) para la barra; null si el API no dice el aforo. */
  pct: number | null;
  agotada: boolean;
  pocas: boolean;
};

/** Resumen de una zona (o de una familia de secciones: «Gradería 2do nivel · 201…»). */
export function resumirGrupo(items: readonly OfertaLite[]): ResumenGrupo {
  const mejor = items.reduce(
    (best, o) => (precioFinal(o) < precioFinal(best) ? o : best),
    items[0]!
  );
  const desde = precioFinal(mejor);
  const todasAgotadas = items.every(agotada);
  const libresConocidos = items.every((o) => typeof o.remainingQuantity === 'number');
  const totalConocido = items.every(
    (o) => typeof o.totalQuantity === 'number' && o.totalQuantity > 0
  );
  const libres = libresConocidos
    ? items.reduce((n, o) => n + (agotada(o) ? 0 : (o.remainingQuantity ?? 0)), 0)
    : null;
  const total = totalConocido ? items.reduce((n, o) => n + (o.totalQuantity ?? 0), 0) : null;
  let pct: number | null = null;
  if (libres !== null && total !== null && total > 0) {
    pct = Math.min(100, Math.round((libres / total) * 100));
    if (libres > 0) pct = Math.max(4, pct);
  }
  return {
    mejor,
    desde,
    variosPrecios: items.some((o) => precioFinal(o) !== desde),
    libres,
    total,
    pct,
    agotada: todasAgotadas,
    pocas: !todasAgotadas && libres !== null && libres <= 20,
  };
}

/**
 * Lugares libres y aforo de TODO el recinto (todas las ofertas): la única cuenta que usan la ficha y la portada, para
 * que digan el mismo número. null si no se puede decir.
 */
export function totalesRecinto(
  ofertas: readonly ConCupo[]
): { libres: number; total: number | null } | null {
  if (!ofertas.length) return null;
  if (!ofertas.every((o) => typeof o.remainingQuantity === 'number')) return null;
  const libres = ofertas.reduce((n, o) => n + (agotada(o) ? 0 : (o.remainingQuantity ?? 0)), 0);
  const aforoConocido = ofertas.every((o) => typeof o.totalQuantity === 'number');
  const total = aforoConocido ? ofertas.reduce((n, o) => n + (o.totalQuantity ?? 0), 0) : null;
  return { libres, total: total !== null && total >= libres ? total : null };
}
