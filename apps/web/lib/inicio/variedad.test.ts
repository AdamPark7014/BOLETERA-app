import assert from 'node:assert/strict';
import { test } from 'node:test';
import { huellaFoto, sinImagenesSeguidas } from './variedad.ts';

const legado = (id: string, src: string) => ({ id, foto: { tipo: 'legado' as const, src } });
const ninguna = (id: string) => ({ id, foto: { tipo: 'ninguna' as const } });

test('cuatro tarjetas con la misma foto al principio quedan separadas, sin quitar ninguna', () => {
  const lista = [
    legado('a1', '/a.jpg'),
    legado('a2', '/a.jpg'),
    legado('a3', '/a.jpg'),
    legado('a4', '/a.jpg'),
    legado('b', '/b.jpg'),
    legado('c', '/c.jpg'),
    legado('d', '/d.jpg'),
    legado('e', '/e.jpg'),
  ];
  const r = sinImagenesSeguidas(lista);
  assert.equal(r.length, lista.length);
  assert.deepEqual(r.map((c) => c.id).sort(), lista.map((c) => c.id).sort());
  for (let i = 1; i < r.length; i++) {
    assert.notEqual(huellaFoto(r[i]!), huellaFoto(r[i - 1]!), `seguidas en ${i}`);
  }
});

test('una lista sin repetidas queda en el mismo orden', () => {
  const lista = [legado('a', '/a.jpg'), legado('b', '/b.jpg'), legado('c', '/c.jpg')];
  assert.deepEqual(
    sinImagenesSeguidas(lista).map((c) => c.id),
    ['a', 'b', 'c']
  );
});

test('si solo quedan repetidas, no pierde ninguna y no se cuelga', () => {
  const lista = [legado('a1', '/a.jpg'), legado('a2', '/a.jpg'), legado('a3', '/a.jpg')];
  assert.deepEqual(
    sinImagenesSeguidas(lista).map((c) => c.id),
    ['a1', 'a2', 'a3']
  );
});

test('los eventos sin foto no cuentan como repetidos entre sí', () => {
  const lista = [ninguna('x'), ninguna('y'), legado('a', '/a.jpg')];
  assert.deepEqual(
    sinImagenesSeguidas(lista).map((c) => c.id),
    ['x', 'y', 'a']
  );
});

test('no modifica la lista que recibe y acepta una vacía', () => {
  const lista = [legado('a', '/a.jpg'), legado('a2', '/a.jpg'), legado('b', '/b.jpg')];
  const copia = [...lista];
  sinImagenesSeguidas(lista);
  assert.deepEqual(lista, copia);
  assert.deepEqual(sinImagenesSeguidas([]), []);
});

test('con separacion 3 no se repite la misma imagen dentro de una fila de cuatro cuando hay donde elegir', () => {
  const lista = [
    legado('a1', '/a.jpg'),
    legado('a2', '/a.jpg'),
    legado('b1', '/b.jpg'),
    legado('a3', '/a.jpg'),
    legado('c1', '/c.jpg'),
    legado('b2', '/b.jpg'),
    legado('d1', '/d.jpg'),
    legado('c2', '/c.jpg'),
  ];
  const r = sinImagenesSeguidas(lista, 3);
  assert.equal(r.length, lista.length);
  assert.deepEqual(r.map((c) => c.id).sort(), lista.map((c) => c.id).sort());
  // Cuatro fotos distintas y separacion 3: ninguna se repite hasta que se acaban las que faltan.
  for (let i = 0; i < 4; i++) {
    const ventana = r.slice(i, i + 4).map(huellaFoto);
    if (i + 4 <= 5) assert.equal(new Set(ventana).size, 4, `repetida en la ventana ${i}`);
  }
});

test('con separacion 3 y solo tres fotos las reparte en rotacion, sin dejar la misma al lado', () => {
  const lista = [
    legado('a1', '/a.jpg'),
    legado('a2', '/a.jpg'),
    legado('a3', '/a.jpg'),
    legado('b1', '/b.jpg'),
    legado('b2', '/b.jpg'),
    legado('c1', '/c.jpg'),
    legado('c2', '/c.jpg'),
    legado('c3', '/c.jpg'),
  ];
  const r = sinImagenesSeguidas(lista, 3);
  assert.equal(r.length, lista.length);
  for (let i = 1; i < r.length; i++) {
    assert.notEqual(huellaFoto(r[i]!), huellaFoto(r[i - 1]!), `seguidas en ${i}`);
  }
  // Los tres primeros son fotos distintas.
  assert.equal(new Set(r.slice(0, 3).map(huellaFoto)).size, 3);
});
