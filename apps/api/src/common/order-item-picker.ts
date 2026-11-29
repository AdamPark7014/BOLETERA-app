/**
 * Asigna cada boleto emitido a una partida de su zona.
 *
 * Antes había una sola partida por zona (`Map(offerId → item)`). Con tipos de comprador una zona
 * puede tener varias (general, Niño, INAPAM…): cada boleto entra a la primera partida de su zona
 * que aún no llega a su cantidad, primero la general. Si sobra un boleto se devuelve la última
 * partida; la revisión «se pagaron N y se emitieron N» por partida detecta el desajuste.
 */
export function makeOrderItemPicker<
  T extends { id: string; offerId: string; quantity: number; buyerTypeId?: string | null },
>(items: T[]): (offerId: string) => T | undefined {
  const byOffer = new Map<string, T[]>();
  for (const item of items) {
    const list = byOffer.get(item.offerId) ?? [];
    list.push(item);
    byOffer.set(item.offerId, list);
  }
  for (const list of byOffer.values()) {
    list.sort((a, b) => {
      const ga = a.buyerTypeId ? 1 : 0;
      const gb = b.buyerTypeId ? 1 : 0;
      return ga - gb || a.id.localeCompare(b.id);
    });
  }
  const used = new Map<string, number>();
  return (offerId: string) => {
    const list = byOffer.get(offerId);
    if (!list?.length) return undefined;
    for (const item of list) {
      const n = used.get(item.id) ?? 0;
      if (n < item.quantity) {
        used.set(item.id, n + 1);
        return item;
      }
    }
    return list[list.length - 1];
  };
}
