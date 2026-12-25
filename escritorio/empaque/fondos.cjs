'use strict';
/**
 * Dibuja las ventanas del instalador (NSIS solo sabe poner imágenes BMP) en cada escala de Windows, para que no se vean
 * borrosas ni al 150 %. Usa el Edge que ya trae Windows. Salen en `salida/fondos`, que se rehace en cada armado y no va a Git.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { PERFILES } = require('../src/perfiles');

const RAIZ = path.join(__dirname, '..');
const ESCALAS = [100, 125, 150, 175, 200];
const pantallas = (corto, version) => ({
  inicio: `<h1>${corto}</h1><p>Versión ${version}</p><div class="fila"><b>Instalar</b><span>Cambiar carpeta</span></div>`,
  instalando: '<h1>Instalando</h1><div class="fila"></div>',
  listo: `<h1>${corto}<br>está lista</h1><div class="fila"><b>Abrir</b></div>`,
  quitar: `<h1>Desinstalar<br>${corto}</h1><div class="fila"><b>Desinstalar</b><span>Cancelar</span></div>`,
  quitando: '<h1>Desinstalando</h1><div class="fila"></div>',
  quitado: `<h1>${corto} se<br>desinstaló</h1><div class="fila"><b>Cerrar</b></div>`,
});
const MARCA = '<div class="marca"><span>Black</span><small>★ TICKET ★</small></div>';
const ESTILO = `
  body{background:#050505;color:#fff;overflow:hidden}
  .i{position:absolute;inset:0;padding:40px 52px 44px;display:flex;flex-direction:column;background:url(heroe.webp) center/cover}
  .marca{align-self:flex-start;margin-left:-5px;font-size:44px}.marca small{color:#d0b896}
  h1{font-size:46px;line-height:1.02;margin-top:auto}p{color:#a9a9b3;font-size:15px;margin-top:10px}
  .fila{display:flex;align-items:center;height:46px;margin-top:34px}
  .fila b{width:140px;height:46px;line-height:46px;text-align:center;border-radius:10px;background:#d0b896;color:#0b0b0d;font-weight:600}
  .fila span{width:160px;text-align:center;color:#c9c9d1;font-size:15px}`;

/** BMP de 24 bits: filas de abajo hacia arriba, en azul-verde-rojo y rellenas a múltiplos de 4. */
function aBmp({ ancho, alto, puntos }) {
  const fila = Math.ceil((ancho * 3) / 4) * 4;
  const bmp = Buffer.alloc(54 + fila * alto);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(ancho, 18);
  bmp.writeInt32LE(alto, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const de = (y * ancho + x) * 4;
      const a = 54 + (alto - 1 - y) * fila + x * 3;
      bmp[a] = puntos[de + 2];
      bmp[a + 1] = puntos[de + 1];
      bmp[a + 2] = puntos[de];
    }
  }
  return bmp;
}

async function dibujar(navegador, cuerpo, width, height, escala) {
  const contexto = await navegador.newContext({
    viewport: { width, height },
    deviceScaleFactor: escala / 100,
  });
  const pagina = await contexto.newPage();
  await pagina.goto(pathToFileURL(path.join(__dirname, 'lienzo.html')).href);
  await pagina.evaluate(
    ([html, css]) => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      document.body.innerHTML = html;
    },
    [cuerpo, ESTILO]
  );
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.waitForLoadState('networkidle');
  const png = (await pagina.screenshot()).toString('base64');
  const crudo = await pagina.evaluate(async (datos) => {
    const imagen = new Image();
    imagen.src = `data:image/png;base64,${datos}`;
    await imagen.decode();
    const lienzo = new OffscreenCanvas(imagen.width, imagen.height).getContext('2d');
    lienzo.drawImage(imagen, 0, 0);
    const { data } = lienzo.getImageData(0, 0, imagen.width, imagen.height);
    let texto = '';
    for (let i = 0; i < data.length; i += 32768)
      texto += String.fromCharCode(...data.subarray(i, i + 32768));
    return { ancho: imagen.width, alto: imagen.height, puntos: btoa(texto) };
  }, png);
  await contexto.close();
  return aBmp({ ...crudo, puntos: Buffer.from(crudo.puntos, 'base64') });
}

async function dibujarFondos(id, version) {
  const destino = path.join(RAIZ, 'salida', 'fondos');
  fs.mkdirSync(destino, { recursive: true });
  const navegador = await chromium.launch({ channel: 'msedge' });
  try {
    for (const [nombre, html] of Object.entries(pantallas(PERFILES[id].corto, version))) {
      const cuerpo = `<div class="i">${MARCA}${html}</div>`;
      await Promise.all(
        ESCALAS.map(async (escala) => {
          const bmp = await dibujar(navegador, cuerpo, 900, 558, escala);
          fs.writeFileSync(path.join(destino, `${nombre}-${escala}.bmp`), bmp);
        })
      );
    }
  } finally {
    await navegador.close();
  }
}

module.exports = { dibujarFondos };
