'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { imprimirDirecto } = require('../src/impresora');
const { prepararRecibo } = require('../src/recibo');

const enWindows = process.platform === 'win32';

test('una impresora que no existe da un error claro', { skip: !enWindows }, () => {
  assert.throws(
    () => imprimirDirecto('BT impresora que no existe', Buffer.from('x'), 'Prueba'),
    /No se encontró la impresora \(Windows 1801\)/
  );
});

// En GitHub Actions se crea una impresora cuyo puerto es un archivo: lo que llega ahí es lo que recibiría la térmica.
const cola = process.env.BT_IMPRESORA_PRUEBA;
const archivo = process.env.BT_IMPRESORA_ARCHIVO;
test('los bytes llegan a Windows tal cual', { skip: !(cola && archivo) }, async () => {
  const recibo = prepararRecibo(
    new TextEncoder().encode('\x1b@Función\n\x1dV\x00\x1bp\x00\x19\x19'),
    { abrirCajon: true }
  );
  imprimirDirecto(cola, recibo, 'Prueba');
  let llego = Buffer.alloc(0);
  for (let i = 0; i < 100 && llego.length < recibo.length; i++) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      llego = fs.readFileSync(archivo);
    } catch {
      // La cola de Windows todavía no crea el archivo o lo tiene abierto.
    }
  }
  assert.deepEqual([...llego], [...recibo]);
});
