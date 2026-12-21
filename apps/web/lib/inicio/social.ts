/**
 * «Continuar con Google» y «Continuar con Apple» en la tienda web.
 *
 * El API ya atiende los dos (`POST /auth/google`, `/auth/apple`) y dice cuáles tiene activos en `GET /app/config`
 * (`social: { google, apple }`, solo booleanos: nunca los identificadores). Pero el botón de la web necesita además el
 * identificador PÚBLICO de la web: el client ID de Google que firma el ID token en el navegador, y el Service ID de Apple con su
 * URL de retorno. Sin esos datos el botón no puede hacer nada, así que un botón sale solo cuando se cumplen las dos cosas:
 * el servidor lo tiene activo y esta web tiene sus identificadores (el error del 20-12: mostrar un botón que responde 503).
 */

export type AccesoSocial = {
  google: { clientId: string } | null;
  apple: { serviceId: string; redirectUri: string } | null;
};

/** Lo que contesta `GET /app/config` en `social` (o nada, si el servidor es anterior o no contestó). */
export type SocialDelServidor = { google?: unknown; apple?: unknown } | null | undefined;

/** Identificadores públicos de ESTA web (variables del servidor de la web, nunca llaves secretas). */
export type IdsSocialWeb = {
  googleClientId?: string;
  appleServiceId?: string;
  appleRedirectUri?: string;
};

export const SIN_SOCIAL: AccesoSocial = { google: null, apple: null };

/** Solo para ver cómo quedan los botones (captura o diseño): `?social=simulado`, jamás en producción. */
export const SOCIAL_SIMULADO: AccesoSocial = {
  google: { clientId: 'simulado' },
  apple: { serviceId: 'simulado', redirectUri: 'simulado' },
};

const texto = (v: string | undefined): string => (typeof v === 'string' ? v.trim() : '');

/** Qué botones salen: el servidor dice `true` y la web tiene sus identificadores. */
export function accesoSocial(servidor: SocialDelServidor, ids: IdsSocialWeb): AccesoSocial {
  const googleClientId = texto(ids.googleClientId);
  const appleServiceId = texto(ids.appleServiceId);
  const appleRedirectUri = texto(ids.appleRedirectUri);
  return {
    google: servidor?.google === true && googleClientId ? { clientId: googleClientId } : null,
    apple:
      servidor?.apple === true && appleServiceId && appleRedirectUri
        ? { serviceId: appleServiceId, redirectUri: appleRedirectUri }
        : null,
  };
}

export function hayAccesoSocial(a: AccesoSocial): boolean {
  return a.google !== null || a.apple !== null;
}

export type ProveedorSocial = 'google' | 'apple';

export function nombreProveedor(p: ProveedorSocial): string {
  return p === 'apple' ? 'Apple' : 'Google';
}

/** Texto en español para un intento que el servidor rechazó (el API ya trae casi todos en español). */
export function mensajeSocial(
  proveedor: ProveedorSocial,
  estado: number,
  codigo: unknown,
  mensajeApi: unknown
): string {
  const nombre = nombreProveedor(proveedor);
  if (estado === 503 || codigo === 'SOCIAL_LOGIN_NOT_CONFIGURED') {
    return `Entrar con ${nombre} no está disponible por ahora. Entra con tu correo.`;
  }
  if (estado === 429) return 'Demasiados intentos. Espera un minuto e inténtalo otra vez.';
  if (typeof mensajeApi === 'string' && mensajeApi.trim() && estado >= 400 && estado < 500) {
    return mensajeApi.trim();
  }
  return `No pudimos entrar con ${nombre}. Inténtalo de nuevo o entra con tu correo.`;
}
