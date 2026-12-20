const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correos de mentira de la taquilla (venta sin correo): nunca reciben avisos. */
export function isRealBuyerEmail(email: string | null | undefined): boolean {
  const e = String(email ?? '')
    .trim()
    .toLowerCase();
  return EMAIL_RE.test(e) && !e.endsWith('.local') && !e.endsWith('@pos.boletera.local');
}
