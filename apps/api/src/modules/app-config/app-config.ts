/**
 * Versión mínima de las apps (Adam, 20-12-2026). Con claves del QR y contratos que
 * cambian, una app vieja no debe seguir operando: si su versión es menor que la
 * mínima, la app muestra «Actualiza la app» y manda a la tienda.
 *
 * Variables (vacías = sin mínimo): APP_MIN_VERSION_ANDROID, APP_MIN_VERSION_IOS,
 * APP_LATEST_VERSION_ANDROID, APP_LATEST_VERSION_IOS, APP_STORE_URL_ANDROID, APP_STORE_URL_IOS.
 */
import { isSocialProviderConfigured } from '../auth/social-token.verifier';

export type AppPlatform = 'android' | 'ios';

const VERSION_RE = /^\d+(\.\d+){0,3}$/;

export function parseVersion(raw: string | null | undefined): number[] | null {
  const v = String(raw ?? '').trim();
  if (!VERSION_RE.test(v)) return null;
  return v.split('.').map((n) => Number(n));
}

/** -1 si a < b, 0 si iguales, 1 si a > b. «1.2» = «1.2.0». */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

function envVersion(name: string, env: NodeJS.ProcessEnv): string | null {
  const v = env[name]?.trim();
  return v && parseVersion(v) ? v : null;
}

function platformConfig(p: AppPlatform, env: NodeJS.ProcessEnv) {
  const key = p.toUpperCase();
  return {
    minVersion: envVersion(`APP_MIN_VERSION_${key}`, env),
    latestVersion: envVersion(`APP_LATEST_VERSION_${key}`, env),
    storeUrl: env[`APP_STORE_URL_${key}`]?.trim() || null,
  };
}

export function buildAppConfig(
  query: { platform?: string; version?: string },
  env: NodeJS.ProcessEnv = process.env
) {
  const platforms = { android: platformConfig('android', env), ios: platformConfig('ios', env) };
  const platform = query.platform?.toLowerCase();
  const current = parseVersion(query.version);
  let status: 'OK' | 'UPDATE_AVAILABLE' | 'UPDATE_REQUIRED' | null = null;
  if ((platform === 'android' || platform === 'ios') && current) {
    const cfg = platforms[platform];
    const min = parseVersion(cfg.minVersion);
    const latest = parseVersion(cfg.latestVersion);
    status =
      min && compareVersions(current, min) < 0
        ? 'UPDATE_REQUIRED'
        : latest && compareVersions(current, latest) < 0
          ? 'UPDATE_AVAILABLE'
          : 'OK';
  }
  return {
    platforms,
    /**
     * Qué botones de «Continuar con…» puede atender este servidor (hay audiencias en `GOOGLE_CLIENT_IDS` /
     * `APPLE_AUDIENCES`). Solo booleanos: nunca los identificadores. Las apps esconden el botón con `false`
     * y lo dejan salir con `true`; sin el campo (un servidor anterior que no lo manda) también sale, y si el intento
     * responde 503 `SOCIAL_LOGIN_NOT_CONFIGURED` se esconde y se dice «Entra con tu correo».
     */
    social: {
      google: isSocialProviderConfigured('google', env),
      apple: isSocialProviderConfigured('apple', env),
    },
    /** Solo si mandas `platform` y `version`. */
    status,
    message:
      status === 'UPDATE_REQUIRED'
        ? 'Hay una versión nueva de Black Ticket. Actualiza la app para seguir.'
        : status === 'UPDATE_AVAILABLE'
          ? 'Hay una versión nueva de Black Ticket.'
          : null,
  };
}
