'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

let impresoraLista = false;
ipcRenderer.on('bt:impresora-lista', (_evento, lista) => {
  impresoraLista = lista;
});

contextBridge.exposeInMainWorld('blackTicketEscritorio', {
  impresoraLista: () => impresoraLista,
  imprimirRecibo: (datos) => ipcRenderer.invoke('bt:imprimir-recibo', datos),
  imprimirPagina: () => ipcRenderer.invoke('bt:imprimir-pagina'),
});

// La taquilla escribe sus recibos en `window.__boleteraPort` (apps/taquilla/lib/thermal.ts). Aquí ese puerto es la
// impresora elegida en esta caja, así que la web no necesita saber que corre dentro del programa.
webFrame.executeJavaScript(`(() => {
  const escritorio = window.blackTicketEscritorio;
  const imprimirNormal = window.print.bind(window);
  let puertoSerie = null;
  const puerto = {
    get writable() {
      return new WritableStream({ write: (datos) => escritorio.imprimirRecibo(datos) });
    },
  };
  Object.defineProperty(window, '__boleteraPort', {
    get: () => puertoSerie || (escritorio.impresoraLista() ? puerto : null),
    set: (nuevo) => { puertoSerie = nuevo; },
  });
  window.print = () => {
    if (escritorio.impresoraLista()) void escritorio.imprimirPagina();
    else imprimirNormal();
  };
})()`);
