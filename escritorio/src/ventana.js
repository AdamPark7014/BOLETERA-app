'use strict';
const path = require('node:path');
const { BrowserWindow, WebContentsView } = require('electron');

const ALTO_BARRA = 38;
const PANTALLAS = path.join(__dirname, 'pantallas');
const SEGURO = { contextIsolation: true, nodeIntegration: false, sandbox: true };
const LOCAL = { ...SEGURO, preload: path.join(PANTALLAS, 'preload.js') };

/**
 * Tres piezas, de atrás hacia adelante: la barra negra, el sitio y la capa. La capa lleva lo que es del programa (preparar
 * la caja, sin conexión, avisos) y solo se ve cuando hay algo que decir; el sitio nunca se mezcla con ella.
 */
function crearVentana({ perfil, pantallaCompleta }) {
  const ventana = new BrowserWindow({
    title: perfil.nombre,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b0b0d',
    autoHideMenuBar: true,
    fullscreen: pantallaCompleta,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0b0d', symbolColor: '#e9e9ed', height: ALTO_BARRA - 1 },
    webPreferences: LOCAL,
  });
  const sitio = new WebContentsView({
    webPreferences: { ...SEGURO, preload: path.join(__dirname, 'preload.js') },
  });
  const capa = new WebContentsView({ webPreferences: LOCAL });
  capa.setBackgroundColor('#00000000');
  capa.setVisible(false);
  ventana.contentView.addChildView(sitio);
  ventana.contentView.addChildView(capa);

  const acomodar = () => {
    const [width, height] = ventana.getContentSize();
    const lugar = { x: 0, y: ALTO_BARRA, width, height: Math.max(0, height - ALTO_BARRA) };
    sitio.setBounds(lugar);
    capa.setBounds(lugar);
  };
  acomodar();
  ventana.on('resize', acomodar);

  // Las piezas de encima no se cierran solas con la ventana.
  ventana.on('closed', () => {
    for (const vista of [sitio, capa]) {
      if (!vista.webContents.isDestroyed()) vista.webContents.close();
    }
  });
  const cargas = Promise.all([
    ventana.loadFile(path.join(PANTALLAS, 'barra.html')),
    capa.webContents.loadFile(path.join(PANTALLAS, 'capa.html')),
  ]);

  let encima = false;
  return {
    ventana,
    sitio: sitio.webContents,
    capa: capa.webContents,
    cargas,
    mostrarCapa(mostrar) {
      if (encima === mostrar) return;
      encima = mostrar;
      capa.setVisible(mostrar);
      (mostrar ? capa : sitio).webContents.focus();
    },
  };
}

/** El arranque se quita solo cuando la ventana ya tiene algo que enseñar. */
function crearArranque(perfil) {
  const arranque = new BrowserWindow({
    title: perfil.nombre,
    width: 760,
    height: 471,
    frame: false,
    resizable: false,
    maximizable: false,
    show: false,
    backgroundColor: '#050505',
    webPreferences: LOCAL,
  });
  arranque.once('ready-to-show', () => arranque.show());
  void arranque.loadFile(path.join(PANTALLAS, 'arranque.html')).catch(() => {});
  return arranque;
}

module.exports = { crearVentana, crearArranque };
