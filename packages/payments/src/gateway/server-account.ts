/**
 * Cuenta CentumPay del servidor (decisión de Adam, 18-12-2026): una sola cuenta
 * para todo, guardada como secreto del servidor igual que la API de Cloudflare.
 *
 * Vive en /opt/secrets/centumpay.env (permisos 600) y cada servicio la recibe
 * por su `.env`/`env_file`. Cualquier sistema del servidor (ExperienceBT, Black
 * Ticket u otro) la toma de estas variables. Nunca va al repo.
 *
 *   CENTUMPAY_API_KEY, CENTUMPAY_API_SECRET, CENTUMPAY_API_TOTP, CENTUMPAY_API_HASH
 *   CENTUMPAY_WEBSITE (opcional: sitio registrado en CentumPay)
 *   CENTUMPAY_WL_NAME (opcional)
 *   CENTUMPAY_TEST_MODE=1 (opcional: ambiente de pruebas)
 */
export const SERVER_GATEWAY_ACCOUNT_ID = 'servidor';

export function centumPayCredentialsFromEnv(
  env: Record<string, string | undefined> = process.env
): Record<string, string> | null {
  const pick = (name: string) => (env[name] ?? '').trim();
  const creds: Record<string, string> = {
    apiKey: pick('CENTUMPAY_API_KEY'),
    apiSecret: pick('CENTUMPAY_API_SECRET'),
    apiTotp: pick('CENTUMPAY_API_TOTP'),
    apiHash: pick('CENTUMPAY_API_HASH'),
  };
  if (!creds.apiKey || !creds.apiSecret || !creds.apiTotp || !creds.apiHash) return null;
  const website = pick('CENTUMPAY_WEBSITE');
  const wlName = pick('CENTUMPAY_WL_NAME');
  if (website) creds.website = website;
  if (wlName) creds.wlName = wlName;
  return creds;
}

export function centumPayServerTestMode(
  env: Record<string, string | undefined> = process.env
): boolean {
  return ['1', 'true', 'si', 'sí'].includes((env.CENTUMPAY_TEST_MODE ?? '').trim().toLowerCase());
}
