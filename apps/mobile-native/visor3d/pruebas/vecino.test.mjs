// Pruebas del «asiento anterior / siguiente» de la vista «Desde tu asiento» (el vecino LIBRE de la misma fila), sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
// El módulo vive en el paquete compartido (`packages/venue-3d/src/seatNeighbor.ts`): la misma regla corre en la web, en Android y
// en iPhone (las apps llevan el visor empaquetado con `pnpm visor3d:movil`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const almacen = join(raiz, 'node_modules/.pnpm');
const carpeta = readdirSync(almacen)
  .filter((d) => /^esbuild@\d/.test(d))
  .sort()
  .pop();
const esbuild = createRequire(join(almacen, carpeta, 'package.json'))(
  join(almacen, carpeta, 'node_modules/esbuild')
);

const salida = join(aqui, '../.salida');
mkdirSync(salida, { recursive: true });
await esbuild.build({
  entryPoints: { vecino: join(raiz, 'packages/venue-3d/src/seatNeighbor.ts') },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const { findAvailableNeighbor, seatNumber } = await import(
  pathToFileURL(join(salida, 'vecino.mjs')).href
);

/** Una fila `fila` de la sección `seccion` con los números dados y su estado (por omisión, libres). */
const fila = (seccion, nombre, numeros, estados = {}) =>
  numeros.map((n, i) => ({
    id: `${seccion}-${nombre}-${n}`,
    label: `${nombre}${n}`,
    row: nombre,
    section: seccion,
    x: i * 0.5,
    y: nombre.charCodeAt(0),
    status: estados[n] ?? 'available',
  }));

test('el número del asiento es el último entero del texto', () => {
  assert.equal(seatNumber('12'), 12);
  assert.equal(seatNumber('A12'), 12);
  assert.equal(seatNumber('B-7'), 7);
  assert.equal(seatNumber('Palco'), null);
});

test('el vecino es el de al lado cuando está libre, en las dos direcciones', () => {
  const asientos = fila('Platea', 'B', [1, 2, 3, 4]);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), 'Platea-B-3');
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', -1), 'Platea-B-1');
});

test('el orden es el del número, no el del texto: el 2 va antes que el 10', () => {
  const asientos = fila('Platea', 'B', [10, 2, 1, 11]);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), 'Platea-B-10');
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-10', 1), 'Platea-B-11');
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', -1), 'Platea-B-1');
});

test('se saltan los asientos vendidos, apartados o bloqueados hasta el siguiente libre', () => {
  const asientos = fila('Platea', 'B', [1, 2, 3, 4, 5], { 3: 'sold', 4: 'held' });
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), 'Platea-B-5');
  const bloqueado = fila('Platea', 'B', [1, 2, 3], { 2: 'blocked' });
  assert.equal(findAvailableNeighbor(bloqueado, 'Platea-B-1', 1), 'Platea-B-3');
});

test('en la orilla de la fila, o con todo lo que queda ocupado, no hay vecino', () => {
  const asientos = fila('Platea', 'B', [1, 2, 3], { 3: 'sold' });
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-1', -1), null);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), null);
});

test('los asientos que la persona ya eligió cuentan como libres aunque estén apartados', () => {
  const asientos = fila('Platea', 'B', [1, 2, 3], { 3: 'held' });
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), null);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1, ['Platea-B-3']), 'Platea-B-3');
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1, new Set(['Platea-B-3'])), 'Platea-B-3');
});

test('no se salta de una fila a otra ni de una sección o nivel a otro', () => {
  const asientos = [
    ...fila('Platea', 'B', [1, 2]),
    ...fila('Platea', 'C', [1, 2]),
    ...fila('Balcón', 'B', [3, 4]),
    { ...fila('Platea', 'B', [9])[0], id: 'otro-nivel', levelId: 'nivel-2' },
  ];
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-2', 1), null);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-C-1', -1), null);
  assert.equal(findAvailableNeighbor(asientos, 'Balcón-B-3', 1), 'Balcón-B-4');
  assert.equal(findAvailableNeighbor(asientos, 'otro-nivel', -1), null);
});

test('un asiento sin fila, desconocido o sin dirección no tiene vecino', () => {
  const asientos = fila('Platea', 'B', [1, 2]);
  assert.equal(findAvailableNeighbor(asientos, 'no-existe', 1), null);
  assert.equal(findAvailableNeighbor(asientos, 'Platea-B-1', 0), null);
  const sinFila = [{ id: 'a', label: '1', x: 0, y: 0 }, { id: 'b', label: '2', x: 1, y: 0 }];
  assert.equal(findAvailableNeighbor(sinFila, 'a', 1), null);
});

test('sin estado conocido el asiento cuenta como libre; un número fraccionario o letras se ordenan por texto natural', () => {
  const sinEstado = [
    { id: 'a', label: 'A', row: 'F', section: 'S', x: 0, y: 0 },
    { id: 'b', label: 'B', row: 'F', section: 'S', x: 1, y: 0 },
  ];
  assert.equal(findAvailableNeighbor(sinEstado, 'a', 1), 'b');
  assert.equal(findAvailableNeighbor(sinEstado, 'b', -1), 'a');
});
