'use strict';
const fs = require('node:fs');
const path = require('node:path');

const PANTALLAS = path.join(__dirname, 'pantallas');
const incrustar = (archivo, tipo) =>
  `url(data:${tipo};base64,${fs.readFileSync(path.join(PANTALLAS, archivo)).toString('base64')})`;

/**
 * Mientras el sitio no abre al público, lo primero que se ve es la puerta del servidor (infra/servidor/portero). Aquí solo
 * se viste como el resto del programa: el formulario, sus textos y lo que envía son los de la puerta. La página se
 * reconoce por su formulario; cuando esa puerta se quite, esto deja de hacer algo.
 */
const ES_LA_PUERTA = 'Boolean(document.querySelector(\'form[action="/_acceso"]\'))';
const estilo = () => `
  @font-face { font-family: BtTitulo; src: ${incrustar('fuentes/archivo-latin-wdth-normal.woff2', 'font/woff2')}; font-weight: 100 900; font-stretch: 62% 125%; }
  @font-face { font-family: BtTexto; src: ${incrustar('fuentes/geist-latin-wght-normal.woff2', 'font/woff2')}; font-weight: 100 900; }
  body { padding: 0 !important; background: #050505 ${incrustar('inicio.webp', 'image/webp')} right 4vw center / auto min(86vh, 900px) no-repeat !important;
    place-items: center start !important; font-family: BtTexto, 'Segoe UI', sans-serif !important; }
  main { max-width: 372px !important; margin-left: clamp(56px, 9vw, 180px); }
  .marca { font: 650 46px/1.04 BtTitulo, 'Segoe UI', sans-serif !important; font-stretch: 112%; letter-spacing: -.015em !important; margin-bottom: 14px !important; }
  .etiqueta { background: transparent !important; color: #d0b896 !important; border: 1px solid rgba(208,184,150,.45); margin-bottom: 18px !important; }
  p { color: #b6b6c0 !important; font-size: 16px !important; margin-bottom: 28px !important; }
  input:not([type=hidden]) { height: 52px !important; border-radius: 14px !important; background: #131315 !important; border-color: #34343a !important; margin-bottom: 18px !important; }
  input:focus { outline: 2px solid #d0b896 !important; }
  button { height: 52px !important; border-radius: 14px !important; color: #1a1206 !important; cursor: default !important;
    background: linear-gradient(180deg, #f0dcb0, #cda767 55%, #b98f4c) !important; box-shadow: inset 0 1px 0 rgba(255,255,255,.55); }
  button:hover { background: linear-gradient(180deg, #fff0cd, #dfbd80 55%, #caa05a) !important; }
  button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }`;

function vestirPuerta(contenido) {
  contenido.on('dom-ready', async () => {
    try {
      if (await contenido.executeJavaScript(ES_LA_PUERTA)) await contenido.insertCSS(estilo());
    } catch (error) {
      console.error('puerta:', error.message);
    }
  });
}

module.exports = { vestirPuerta };
