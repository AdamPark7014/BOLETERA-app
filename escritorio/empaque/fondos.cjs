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
const ANCHO = 960;
const ALTO = 600;
/** foto: cuadro fijo que queda si no corre el video. Los botones van aparte, en reposo y con el cursor encima. */
const pantallas = (corto, version) => ({
  inicio: {
    foto: 'inicio',
    html: `<h1>${corto}</h1><p>Versión ${version}</p>`,
    principal: 'Instalar',
    otro: ['Cambiar carpeta', 160],
  },
  instalando: { foto: 'instalando', html: '<h1>Instalando</h1><p>Toma menos de un minuto</p>' },
  listo: {
    foto: 'listo',
    html: `<h1>${corto}<br>está lista</h1>`,
    principal: 'Abrir',
    otro: ['Cerrar', 132],
  },
  quitar: {
    foto: 'quitar',
    html: `<h1>Desinstalar<br>${corto}</h1>`,
    principal: 'Desinstalar',
    otro: ['Cancelar', 132],
  },
  quitando: { foto: 'quitar', html: '<h1>Desinstalando</h1>' },
  quitado: { foto: 'quitar', html: `<h1>${corto}<br>se desinstaló</h1>`, principal: 'Cerrar' },
});
const MARCA = '<div class="marca"><span>Black</span><small>★ TICKET ★</small></div>';
const VENTANA = `<svg class="chico" viewBox="0 0 48 40"><path d="M19 20.5h10"/></svg>
  <svg class="cerrar" viewBox="0 0 48 40"><path d="m19 15 10 10m0-10L19 25"/></svg>`;
const ESTILO = `
  body{background:#050505;color:#fff;overflow:hidden}
  .foto{position:absolute;left:400px;top:0;width:560px;height:600px}
  .i{position:absolute;inset:0}
  .marca{position:absolute;left:50px;top:48px;font-size:48px}.marca small{color:#d0b896}
  .texto{position:absolute;left:56px;bottom:136px;white-space:nowrap}
  h1{font-size:var(--letra,54px);line-height:1.04}p{color:#a9a9b3;font-size:16px;margin-top:12px}
  b,.otro{position:absolute;top:496px;height:52px;line-height:52px;text-align:center;border-radius:14px}
  b{left:56px;width:164px;color:#1a1206;font-weight:600;font-size:16.5px;
    background:linear-gradient(180deg,#f0dcb0,#cda767 55%,#b98f4c);box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
  .otro{left:228px;color:#c9c9d1;font-size:15.5px}
  svg{position:absolute;top:0;width:48px;height:40px;color:#b9b9c3;stroke-width:1.2}.chico{left:864px}.cerrar{left:912px}
  .encima b{background:linear-gradient(180deg,#fff0cd,#dfbd80 55%,#caa05a)}
  .encima .otro{background:#1a1a1d;color:#fff}
  .encima svg{background:#1f1f23;color:#fff}.encima .cerrar{background:#c42b1c}`;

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

async function aCrudo(pagina, png) {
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
  }, png.toString('base64'));
  return aBmp({ ...crudo, puntos: Buffer.from(crudo.puntos, 'base64') });
}

async function dibujarEscala(navegador, cuadros, escala, destino) {
  const contexto = await navegador.newContext({
    viewport: { width: ANCHO, height: ALTO },
    deviceScaleFactor: escala / 100,
  });
  const pagina = await contexto.newPage();
  await pagina.goto(pathToFileURL(path.join(__dirname, 'lienzo.html')).href);
  await pagina.addStyleTag({ content: ESTILO });
  const guardar = async (nombre, clip) =>
    fs.writeFileSync(
      path.join(destino, `${nombre}-${escala}.bmp`),
      await aCrudo(pagina, await pagina.screenshot({ clip }))
    );
  const recortar = async (nombre, clip) => {
    for (const encima of [0, 1]) {
      await pagina.evaluate((si) => document.body.classList.toggle('encima', si), encima === 1);
      await guardar(`${nombre}-${encima}`, clip);
    }
    await pagina.evaluate(() => document.body.classList.remove('encima'));
  };
  for (const [nombre, { foto, html, principal, otro }] of Object.entries(cuadros)) {
    await pagina.evaluate(
      async (cuerpo) => {
        document.body.innerHTML = cuerpo;
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
        // «Administración» es más larga que la columna: baja la letra hasta que quepa.
        const letra = document.querySelector('.texto');
        for (let t = 54; letra.offsetWidth > 356 && t > 30; t--)
          letra.style.setProperty('--letra', `${t}px`);
      },
      `<div class="i"><img class="foto" src="../../empaque/escenas/${foto}.png">${MARCA}${nombre.endsWith('ando') ? '' : VENTANA}
        <div class="texto">${html}</div>${principal ? `<b>${principal}</b>` : ''}
        ${otro ? `<span class="otro" style="width:${otro[1]}px">${otro[0]}</span>` : ''}</div>`
    );
    await guardar(nombre);
    if (nombre === 'inicio') {
      await recortar('cerrar', { x: 912, y: 0, width: 48, height: 40 });
      await recortar('chico', { x: 864, y: 0, width: 48, height: 40 });
    }
    if (principal) await recortar(`${nombre}-principal`, { x: 56, y: 496, width: 164, height: 52 });
    if (otro) await recortar(`${nombre}-otro`, { x: 228, y: 496, width: otro[1], height: 52 });
  }
  await contexto.close();
}

async function dibujarFondos(id, version) {
  const destino = path.join(RAIZ, 'salida', 'fondos');
  fs.mkdirSync(destino, { recursive: true });
  const cuadros = pantallas(PERFILES[id].corto, version);
  const navegador = await chromium.launch({ channel: 'msedge' });
  try {
    await Promise.all(ESCALAS.map((e) => dibujarEscala(navegador, cuadros, e, destino)));
  } finally {
    await navegador.close();
  }
}

module.exports = { dibujarFondos };
