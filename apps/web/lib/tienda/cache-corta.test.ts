import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crearCacheCorta } from './cache-corta.ts';

test('dentro del plazo se pide una sola vez, también si llegan juntas', async () => {
  const cache = crearCacheCorta();
  let veces = 0;
  const pedir = async () => ++veces;
  const [a, b] = await Promise.all([cache('k', 1000, pedir, 0), cache('k', 1000, pedir, 10)]);
  assert.deepEqual([a, b, veces], [1, 1, 1]);
  assert.equal(await cache('k', 1000, pedir, 1001), 2);
});

test('un error no se guarda', async () => {
  const cache = crearCacheCorta();
  await assert.rejects(cache('k', 1000, async () => Promise.reject(new Error('x')), 0));
  assert.equal(await cache('k', 1000, async () => 'bien', 1), 'bien');
});

test('no crece sin tope', async () => {
  const cache = crearCacheCorta(2);
  let veces = 0;
  const pedir = async () => ++veces;
  await cache('a', 1000, pedir, 0);
  await cache('b', 1000, pedir, 0);
  await cache('c', 1000, pedir, 0);
  assert.equal(await cache('a', 1000, pedir, 1), 4);
});

test('con máximo, lo guardado no dura más aunque se pida', async () => {
  const cache = crearCacheCorta(200, 3000);
  let veces = 0;
  const pedir = async () => ++veces;
  await cache('k', 30_000, pedir, 0);
  assert.equal(await cache('k', 30_000, pedir, 2999), 1);
  assert.equal(await cache('k', 30_000, pedir, 3001), 2);
});
