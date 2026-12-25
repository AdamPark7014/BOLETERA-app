'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { cuidarConexion } = require('../src/conexion');
const { cuidarActualizaciones } = require('../src/actualizaciones');

const URL_SITIO = 'https://taquilla.ejemplo.test/';

function paginaFalsa() {
  const pagina = new EventEmitter();
  pagina.cargas = [];
  pagina.isDestroyed = () => false;
  pagina.loadURL = async (url) => void pagina.cargas.push(url);
  return pagina;
}

test('sin conexión reintenta cada vez más espaciado y avisa solo al cambiar', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pagina = paginaFalsa();
  const cambios = [];
  cuidarConexion(pagina, URL_SITIO, (hay) => cambios.push(hay));
  const falla = () => pagina.emit('did-fail-load', {}, -106, '', `${URL_SITIO}corte`, true);

  for (const segundos of [2, 5, 10, 30, 30]) {
    falla();
    const antes = pagina.cargas.length;
    t.mock.timers.tick(segundos * 1000 - 1);
    assert.equal(pagina.cargas.length, antes);
    t.mock.timers.tick(1);
    assert.equal(pagina.cargas.length, antes + 1);
  }
  assert.equal(pagina.cargas.at(-1), `${URL_SITIO}corte`);
  pagina.emit('did-navigate', {}, URL_SITIO, 200);
  assert.deepEqual(cambios, [false, true]);
});

test('una carga cancelada, un recuadro interno o un 401 no cuentan como caída', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pagina = paginaFalsa();
  cuidarConexion(pagina, URL_SITIO);
  pagina.emit('did-fail-load', {}, -3, '', URL_SITIO, true);
  pagina.emit('did-fail-load', {}, -106, '', URL_SITIO, false);
  pagina.emit('did-navigate', {}, URL_SITIO, 401);
  t.mock.timers.tick(60000);
  assert.deepEqual(pagina.cargas, []);
});

test('la versión nueva se baja sola, avisa una vez y nunca cierra el programa', async () => {
  const actualizador = new EventEmitter();
  let busquedas = 0;
  actualizador.checkForUpdates = async () => {
    busquedas += 1;
    if (busquedas === 1) throw new Error('sin internet');
    actualizador.emit('update-downloaded', { version: '1.1.0' });
    return { downloadPromise: Promise.resolve() };
  };
  actualizador.quitAndInstall = () => assert.fail('no debe cerrar el programa');
  const versiones = [];
  const cuidado = cuidarActualizaciones(actualizador, (version) => versiones.push(version));
  await cuidado.primera;
  assert.deepEqual(versiones, []);
  await cuidado.buscar();
  await cuidado.buscar();
  cuidado.detener();
  assert.deepEqual(versiones, ['1.1.0']);
  assert.equal(busquedas, 2);
  assert.equal(actualizador.autoInstallOnAppQuit, true);
});
