'use strict';

/**
 * Qué puede abrir la ventana. Solo su propio sitio vive dentro del programa: así una liga ajena nunca queda junto a la
 * impresora ni a la sesión del cajero.
 */
function mismoOrigen(url, urlDelPerfil) {
  try {
    return new URL(url).origin === new URL(urlDelPerfil).origin;
  } catch {
    return false;
  }
}

/** `dentro`: en la ventana. `papel`: ventana en blanco que la taquilla usa para imprimir. `fuera`: navegador. */
function destinoDe(url, urlDelPerfil) {
  if (url === 'about:blank' || url === '') return 'papel';
  if (mismoOrigen(url, urlDelPerfil)) return 'dentro';
  try {
    return new URL(url).protocol === 'https:' ? 'fuera' : 'bloquear';
  } catch {
    return 'bloquear';
  }
}

/** Cámara para leer boletos, avisos, copiar folios y pantalla completa. Todo lo demás se niega. */
const PERMISOS = new Set(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen']);

function permisoConcedido(permiso, urlQuePide, urlDelPerfil) {
  return PERMISOS.has(permiso) && mismoOrigen(urlQuePide, urlDelPerfil);
}

module.exports = { destinoDe, mismoOrigen, permisoConcedido };
