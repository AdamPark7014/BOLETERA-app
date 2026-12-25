'use strict';
const { mismoOrigen } = require('./navegacion');

const ESPERAS_S = [2, 5, 10, 30];
/** Chromium avisa así cuando una carga se canceló a propósito, por ejemplo una liga que se fue al navegador. */
const CANCELADA = -3;

const esperaDe = (intento) => ESPERAS_S[Math.min(intento, ESPERAS_S.length - 1)] * 1000;

/**
 * Vuelve a cargar la página que no abrió hasta que abra. Solo actúa cuando la página completa falla: con la taquilla ya
 * abierta, vender sin internet es cosa de la web y aquí no se recarga nada.
 */
function cuidarConexion(contenido, url, alCambiar = () => {}) {
  let intento = 0;
  let reloj = null;
  let conectado = true;

  const cambiar = (nuevo) => {
    if (conectado === nuevo) return;
    conectado = nuevo;
    alCambiar(conectado);
  };
  const fallo = (destino) => {
    cambiar(false);
    clearTimeout(reloj);
    const pendiente = mismoOrigen(destino, url) ? destino : url;
    reloj = setTimeout(() => {
      // El error llega también por `did-fail-load`, que programa el siguiente intento.
      if (!contenido.isDestroyed()) contenido.loadURL(pendiente).catch(() => {});
    }, esperaDe(intento));
    intento += 1;
  };

  contenido.on('did-fail-load', (_evento, codigo, _texto, destino, esPrincipal) => {
    if (esPrincipal && codigo !== CANCELADA) fallo(destino);
  });
  contenido.on('did-navigate', (_evento, destino, estado) => {
    if (estado >= 502 && estado <= 504) return fallo(destino);
    clearTimeout(reloj);
    intento = 0;
    return cambiar(true);
  });
  contenido.once('destroyed', () => clearTimeout(reloj));
}

module.exports = { cuidarConexion, esperaDe };
