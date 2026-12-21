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
