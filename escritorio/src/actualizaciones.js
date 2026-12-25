'use strict';

const CADA_MS = 4 * 60 * 60 * 1000;

/**
 * Busca y baja la versión nueva en segundo plano, y se instala sola cuando la persona cierra el programa. Nunca lo cierra
 * por su cuenta: puede haber un turno abierto. Sin internet o con el servidor caído, se queda con la versión que tiene.
 */
function cuidarActualizaciones(actualizador, alEstarLista = () => {}) {
  actualizador.autoDownload = true;
  actualizador.autoInstallOnAppQuit = true;
  actualizador.allowDowngrade = false;

  let lista = false;
  actualizador.on('error', (error) => console.error('actualización:', error.message));
  actualizador.on('update-downloaded', ({ version }) => {
    lista = true;
    alEstarLista(version);
  });

  // La falla ya se anota en `error`; aquí solo se evita una promesa sin atender.
  const buscar = async () => {
    if (lista) return;
    try {
      const hallazgo = await actualizador.checkForUpdates();
      await hallazgo?.downloadPromise;
    } catch {
      /* se vuelve a buscar en la siguiente vuelta */
    }
  };
  const reloj = setInterval(buscar, CADA_MS);
  reloj.unref?.();
  return { primera: buscar(), buscar, detener: () => clearInterval(reloj) };
}

module.exports = { cuidarActualizaciones };
