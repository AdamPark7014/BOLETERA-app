const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correos de mentira (taquilla sin correo, cuentas borradas o de apartado): nunca reciben avisos. */
export function isRealBuyerEmail(email: string | null | undefined): boolean {
  const e = String(email ?? '')
    .trim()
    .toLowerCase();
  // `.invalid` está reservado (RFC 2606) y `.local` cubre también `@pos.boletera.local`.
  return EMAIL_RE.test(e) && !e.endsWith('.local') && !e.endsWith('.invalid');
}
