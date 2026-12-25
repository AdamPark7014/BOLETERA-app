import { normalizeEmail } from './email-match';

/**
 * Cuentas exentas de entrar con código (25-12-2026): el personal (todo rol distinto de CUSTOMER) y las cuentas de
 * prueba con las que Apple y Google revisan las apps (`REVIEW_ACCOUNT_EMAILS` en el `.env` del servidor, separadas por
 * coma; nunca en el repo). Exentas de bloquearse, NO de la regla: nada les llega por correo sin verificarlo.
 */
export function isReviewAccount(email: string | null | undefined): boolean {
  const wanted = normalizeEmail(email);
  return (
    !!wanted &&
    (process.env.REVIEW_ACCOUNT_EMAILS ?? '')
      .split(',')
      .some((value) => normalizeEmail(value) === wanted)
  );
}

export function isExemptFromCode(user: { role: string; email?: string | null }): boolean {
  return user.role !== 'CUSTOMER' || isReviewAccount(user.email);
}
