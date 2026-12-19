/**
 * ¿En qué entorno corre el proceso? (auditoría de seguridad, 19-12-2026)
 *
 * El servidor de blackticketapp.com corre con `NODE_ENV=staging` (ver
 * infra/servidor/docker-compose.yml), así que toda protección escrita como
 * `NODE_ENV === 'production'` estaba APAGADA en el servidor real: el enlace para
 * cambiar contraseña salía en la respuesta, la confirmación de pago «demo» del
 * comprador existía y el PIN de gerente aceptaba 2468.
 *
 * Regla desde hoy: los atajos de desarrollo solo existen cuando el proceso dice
 * de forma explícita que es desarrollo o pruebas. Cualquier otro valor
 * (production, staging, vacío en un contenedor…) se trata como servidor real.
 */

const DEV_RUNTIMES = new Set(['development', 'test']);

/** `true` solo en la laptop o en las pruebas (`NODE_ENV` development/test o sin definir fuera de un contenedor). */
export function isDevRuntime(env: Record<string, string | undefined> = process.env): boolean {
  const nodeEnv = (env.NODE_ENV ?? '').trim().toLowerCase();
  if (DEV_RUNTIMES.has(nodeEnv)) return true;
  // Sin NODE_ENV: `pnpm dev` y los scripts locales. Las imágenes de Docker fijan
  // NODE_ENV=production (Dockerfile) y el compose lo sobrescribe, nunca queda vacío.
  return nodeEnv === '';
}

/**
 * Pagos de mentira (Banorte sin credenciales, confirmación «demo» del comprador).
 * Solo en desarrollo/pruebas, o en un servidor de ensayo que lo pida a propósito
 * con `PAYMENTS_DEMO=1` (nunca en `NODE_ENV=production`).
 */
export function demoPaymentsAllowed(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (isDevRuntime(env)) return true;
  const nodeEnv = (env.NODE_ENV ?? '').trim().toLowerCase();
  return nodeEnv !== 'production' && (env.PAYMENTS_DEMO ?? '').trim() === '1';
}
