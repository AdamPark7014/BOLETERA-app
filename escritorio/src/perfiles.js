'use strict';

/** Un programa por puesto. Los dos comparten todo el código; solo cambian estos datos. */
const PERFILES = {
  taquilla: {
    id: 'taquilla',
    nombre: 'Black Ticket Taquilla',
    corto: 'Taquilla',
    appId: 'com.blackticketapp.escritorio.taquilla',
    url: 'https://taquilla.blackticketapp.com/',
    imprime: true,
  },
  administracion: {
    id: 'administracion',
    nombre: 'Black Ticket Administración',
    corto: 'Administración',
    appId: 'com.blackticketapp.escritorio.administracion',
    url: 'https://admin.blackticketapp.com/',
    imprime: false,
  },
};

/** El instalador fija el perfil en `empaquetado`; en desarrollo se elige con `--perfil=`. */
function elegirPerfil(argumentos, empaquetado) {
  const pedido = argumentos.find((a) => a.startsWith('--perfil='))?.slice('--perfil='.length);
  const id = empaquetado || pedido || 'taquilla';
  if (!Object.hasOwn(PERFILES, id)) throw new Error(`Perfil desconocido: ${id}`);
  return PERFILES[id];
}

module.exports = { PERFILES, elegirPerfil };
