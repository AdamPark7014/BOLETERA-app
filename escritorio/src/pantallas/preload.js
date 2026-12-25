'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('programa', {
  alCambiar: (pintar) => ipcRenderer.on('bt:estado', (_evento, estado) => pintar(estado)),
  hacer: (accion, datos) => ipcRenderer.send('bt:accion', accion, datos),
});
