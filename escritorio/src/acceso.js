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
  body { padding: 0 !important; background: #050505 ${incrustar('inicio.webp', 'image/webp')} right max(4vw, 50vw - 800px) center / auto min(86vh, 900px, calc(94vw - 440px)) no-repeat !important;
    place-items: center start !important; font-family: BtTexto, 'Segoe UI', sans-serif !important; }
  main { max-width: 372px !important; margin-left: max(56px, min(round(9vw, 8px), 184px), calc(50vw - 720px)); }
  .marca { font: 650 40px/1.1 BtTitulo, 'Segoe UI', sans-serif !important; font-stretch: 112%; letter-spacing: -.015em !important; margin-bottom: 16px !important; }
  h1 { text-wrap: balance; }
  .error { font-size: 16px !important; padding: 12px 16px !important; }
  .etiqueta { padding: 4px 12px !important; font-size: 16px !important; background: transparent !important; color: #d0b896 !important; border: 1px solid rgba(208,184,150,.45); margin-bottom: 16px !important; }
  p { color: #b6b6c0 !important; font-size: 18px !important; margin-bottom: 28px !important; }
  label { margin-bottom: 8px !important; font-size: 16px !important; color: #d6d6dd !important; }
  input, button { font-family: inherit !important; font-size: 18px !important; }
  input:not([type=hidden]) { padding: 0 16px !important; height: 52px !important; border-radius: 14px !important; background: #131315 !important; border-color: #6f6f7a !important; margin-bottom: 16px !important; }
  input:focus { outline: 2px solid #d0b896 !important; }
  button { height: 52px !important; border-radius: 14px !important; color: #1a1206 !important; cursor: default !important;
    background: linear-gradient(180deg, #f0dcb0, #d3ae70 55%, #c79d5a) !important; box-shadow: inset 0 1px 0 rgba(255,255,255,.55); }
  button:hover { background: linear-gradient(180deg, #fff0cd, #dfbd80 55%, #caa05a) !important; }
  button { transition: transform .14s; }
  button:active { background: linear-gradient(180deg, #d9c28f, #c79d5a) !important; transform: scale(.985); }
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
