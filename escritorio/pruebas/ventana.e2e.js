'use strict';
/**
 * Abre el programa de verdad contra un sitio de mentira en esta computadora. No toca producción ni imprime: la impresora
 * elegida no existe, y con eso se prueba también el aviso. Se corre aparte: `npm run test:ventana`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function esperar(condicion, que) {
  for (let i = 0; i < 50; i++) {
    if (await condicion()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`No pasó a tiempo: ${que}`);
}

async function abrir(t, caja, fallas = 0) {
  let porFallar = fallas;
  const sitio = http.createServer((req, res) => {
    if (porFallar > 0) {
      porFallar -= 1;
      // Primero sin respuesta, como sin internet; después 502, como un servidor reiniciándose.
      if (porFallar % 2) return req.socket.destroy();
      return res.writeHead(502).end('<h1>Bad Gateway</h1>');
    }
    if (req.url === '/ajena')
      return res.writeHead(302, { location: 'https://ejemplo.invalid/' }).end();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><title>Sitio</title><h1>Taquilla de prueba</h1>');
  });
  await new Promise((r) => sitio.listen(0, '127.0.0.1', r));
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-ventana-'));
  if (caja) fs.writeFileSync(path.join(datos, 'caja.json'), JSON.stringify(caja));
  const url = `http://127.0.0.1:${sitio.address().port}/`;
  let programa;
  t.after(async () => {
    await programa?.close();
    sitio.close();
    fs.rmSync(datos, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  programa = await _electron.launch({
    args: [path.join(__dirname, '..'), '--perfil=taquilla'],
    env: { ...process.env, BT_URL: url, BT_DATOS: datos },
    timeout: 20000,
  });
  await programa.evaluate(({ dialog, shell }) => {
    globalThis.avisos = [];
    globalThis.abiertas = [];
    dialog.showMessageBox = async (_ventana, opciones) => {
      globalThis.avisos.push(opciones.message);
      return { response: 1 };
    };
    shell.openExternal = async (destino) => void globalThis.abiertas.push(destino);
  });
  const pagina = await programa.firstWindow();
  await pagina.waitForSelector('h1:text("Taquilla de prueba")', { state: 'attached' });
  return { programa, pagina, url };
}

test('sin impresora, la web usa su impresión de siempre y no alcanza a Node', async (t) => {
  const { pagina } = await abrir(t);
  assert.equal(await pagina.evaluate(() => window.__boleteraPort), null);
  assert.deepEqual(await pagina.evaluate(() => [typeof window.require, typeof window.process]), [
    'undefined',
    'undefined',
  ]);
});

test('una liga ajena sale al navegador y la ventana no se mueve', async (t) => {
  const { programa, pagina, url } = await abrir(t);
  await pagina.evaluate(() => void window.open('https://wa.me/521'));
  await pagina.evaluate(() => void (location.href = '/ajena'));
  await esperar(
    async () => (await programa.evaluate(() => globalThis.abiertas.length)) === 2,
    'dos ligas al navegador'
  );
  assert.deepEqual(await programa.evaluate(() => globalThis.abiertas), [
    'https://wa.me/521',
    'https://ejemplo.invalid/',
  ]);
  assert.equal(pagina.url(), url);
});

test('con térmica elegida, el recibo llega al programa y una falla se avisa cada vez', async (t) => {
  const { programa, pagina } = await abrir(t, { impresora: 'BT impresora que no existe' });
  await esperar(() => pagina.evaluate(() => Boolean(window.__boleteraPort)), 'impresora lista');
  // Igual que `printViaSerial` de la taquilla, dos veces: una falla no debe dejar muerto el puerto.
  const enviar = () =>
    pagina.evaluate(async () => {
      const escritor = window.__boleteraPort.writable.getWriter();
      await escritor.write(new TextEncoder().encode('\x1b@Función'));
      escritor.releaseLock();
    });
  await enviar();
  await enviar();
  await esperar(
    async () => (await programa.evaluate(() => globalThis.avisos.length)) === 2,
    'dos avisos'
  );
});

test('si el sitio no abre, se vuelve a intentar solo hasta que abre', async (t) => {
  const { pagina, url } = await abrir(t, null, 2);
  assert.equal(pagina.url(), url);
});
