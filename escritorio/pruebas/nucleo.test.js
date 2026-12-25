'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PERFILES, elegirPerfil } = require('../src/perfiles');
const { destinoDe, permisoConcedido } = require('../src/navegacion');
const { crearPreferencias } = require('../src/preferencias');
const { PAGINA_858, PULSO_CAJON, prepararRecibo } = require('../src/recibo');
const { crearAvisos } = require('../src/avisos');

const url = PERFILES.taquilla.url;
const utf8 = (texto) => new TextEncoder().encode(texto);

test('el instalador manda sobre el argumento y un perfil raro no abre nada', () => {
  assert.equal(elegirPerfil(['--perfil=taquilla'], 'administracion').id, 'administracion');
  assert.equal(elegirPerfil(['--perfil=administracion']).id, 'administracion');
  assert.throws(() => elegirPerfil(['--perfil=constructor']));
});

test('solo su propio sitio vive dentro de la ventana', () => {
  assert.equal(destinoDe('https://taquilla.blackticketapp.com/_acceso', url), 'dentro');
  assert.equal(destinoDe('https://wa.me/5215500000000', url), 'fuera');
  assert.equal(destinoDe('https://taquilla.blackticketapp.com.otro.com/', url), 'fuera');
  assert.equal(destinoDe('http://taquilla.blackticketapp.com/', url), 'bloquear');
  assert.equal(destinoDe('file:///C:/Windows/system32/calc.exe', url), 'bloquear');
  assert.equal(destinoDe('javascript:alert(1)', url), 'bloquear');
  assert.equal(destinoDe('about:blank', url), 'papel');
});

test('los permisos son pocos y solo para su sitio', () => {
  assert.equal(permisoConcedido('media', url, url), true);
  assert.equal(permisoConcedido('media', 'https://otro.com/', url), false);
  assert.equal(permisoConcedido('geolocation', url, url), false);
});

test('la página 858 tiene sus 128 letras y el español cae donde debe', () => {
  assert.equal([...PAGINA_858].length, 128);
  const recibo = prepararRecibo(utf8('\x1b@áéíóúñÑü¿¡€·'), { abrirCajon: true });
  assert.deepEqual(
    [...recibo],
    [27, 64, 27, 116, 19, 0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0x81, 0xa8, 0xad, 0xd5, 0xfa]
  );
});

test('lo que la térmica no tiene se cambia por algo legible', () => {
  const texto = prepararRecibo(utf8('A—B “x” ő 漢'), { abrirCajon: true }).subarray(5);
  assert.equal(texto.toString('latin1'), 'A-B "x" o ?');
});

test('el cajón se abre o no sin tocar el resto del recibo', () => {
  const venta = utf8('\x1b@TOTAL: $10.00\n\x1dV\x00\x1bp\x00\x19\x19');
  const con = prepararRecibo(venta, { abrirCajon: true });
  const sin = prepararRecibo(venta, { abrirCajon: false });
  assert.ok(con.includes(PULSO_CAJON));
  assert.ok(!sin.includes(PULSO_CAJON));
  assert.deepEqual(con.subarray(0, sin.length), sin);
});

test('las preferencias sobreviven a cerrar, a un archivo dañado y a datos ajenos', (t) => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-caja-'));
  t.after(() => fs.rmSync(carpeta, { recursive: true }));
  crearPreferencias(carpeta).guardar({
    impresora: 'EPSON TM-T20III',
    abrirCajon: false,
    clave: 'x',
  });
  const leidas = crearPreferencias(carpeta).leer();
  assert.equal(leidas.impresora, 'EPSON TM-T20III');
  assert.equal(leidas.abrirCajon, false);
  assert.equal('clave' in leidas, false);
  fs.writeFileSync(path.join(carpeta, 'caja.json'), '{"impreso');
  assert.equal(crearPreferencias(carpeta).leer().impresora, null);
});

test('los avisos salen de uno en uno y un doble toque no contesta el siguiente', async () => {
  const avisos = crearAvisos(() => {});
  const primero = avisos.preguntar({ titulo: 'A', volver: true });
  const segundo = avisos.preguntar({ titulo: 'B' });
  const { id } = avisos.actual();
  avisos.responder(id, null);
  avisos.responder(id, true);
  assert.equal(await primero, null);
  assert.equal(avisos.actual().titulo, 'B');
  avisos.responder(avisos.actual().id, null);
  assert.equal(await segundo, false);
  assert.equal(avisos.actual(), null);
});
