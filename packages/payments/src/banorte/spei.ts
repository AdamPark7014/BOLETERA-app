/**
 * Referencia SPEI única ligada a la orden (abono a cuenta Banorte).
 * El concepto lo ve el comprador en su banca: lleva la marca «BLACK TICKET», no el nombre interno del repo.
 * Nada lo lee para conciliar: la orden se liga por `reference`.
 */
export function buildSpeiReference(
  publicId: string,
  accountClabe: string
): {
  clabe: string;
  concept: string;
  reference: string;
} {
  const reference = publicId
    .replace(/[^A-Z0-9]/gi, '')
    .slice(-12)
    .toUpperCase();
  return {
    clabe: accountClabe,
    concept: `BLACK TICKET ${reference}`,
    reference,
  };
}
