/** Origen de la tienda pública (el dominio principal). En desarrollo, la tienda corre en el puerto 3040. */
export const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3040').replace(
  /\/$/,
  ''
);

/**
 * Origen de la taquilla. En desarrollo corre en el puerto 3002; en el servidor es el subdominio «taquilla.» de la
 * tienda, salvo que `NEXT_PUBLIC_TAQUILLA_URL` diga otra cosa.
 */
export const TAQUILLA_URL = (
  process.env.NEXT_PUBLIC_TAQUILLA_URL ||
  (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(WEB_URL)
    ? 'http://localhost:3002'
    : WEB_URL.replace(/^(https?:\/\/)(www\.)?/, '$1taquilla.'))
).replace(/\/$/, '');

/**
 * Las portadas y fotos que vienen como ruta relativa («/demo/portadas/x.jpg») viven en la tienda, no en el admin:
 * se piden al dominio de la tienda para que no den 404.
 */
export function publicAsset(src: string | null | undefined): string | null {
  if (!src) return null;
  return src.startsWith('/') && !src.startsWith('//') ? `${WEB_URL}${src}` : src;
}
