/**
 * Zona(s) de una venta del Corte de caja (21-12-2026). `recentSales` del resumen del turno ya traía el evento y la
 * cantidad; las apps necesitan además la zona («2 × Platea baja»). Campo aditivo: `zoneName` y `zones`.
 *
 * Una orden puede traer varias partidas de la misma oferta (por tipo de comprador): se juntan por oferta. El nombre
 * es el de la oferta o, si no lo tiene, el de su zona (igual que el resumen del promotor).
 */
export type SaleItemWithOffer = {
  quantity: number;
  offerId?: string | null;
  offer?: { name?: string | null; zone?: string | null } | null;
};

export type SaleZone = { offerId: string | null; name: string; quantity: number };

export function zonesOfSale(items: SaleItemWithOffer[]): {
  zoneName: string | null;
  zones: SaleZone[];
} {
  const byOffer = new Map<string, SaleZone>();
  for (const it of items) {
    const name = (it.offer?.name || it.offer?.zone || '').trim();
    if (!name) continue;
    const key = it.offerId ?? `n:${name}`;
    const row = byOffer.get(key) ?? { offerId: it.offerId ?? null, name, quantity: 0 };
    row.quantity += Number(it.quantity) || 0;
    byOffer.set(key, row);
  }
  // Primero la zona con más boletos; a igualdad, el orden en que vinieron las partidas.
  const zones = [...byOffer.values()].sort((a, b) => b.quantity - a.quantity);
  return { zoneName: zones.length ? zones.map((z) => z.name).join(' + ') : null, zones };
}
