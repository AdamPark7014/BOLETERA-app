// Pruebas del armado de datos del visor (sin navegador): node --test apps/mobile-native/visor3d/pruebas/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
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
  entryPoints: { datos: join(aqui, '../src/datos.ts'), colores: join(aqui, '../src/colores.ts') },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  nodePaths: [join(raiz, 'packages/venue-3d/node_modules')],
  logLevel: 'error',
});
const { preparar, estadosDeInteractive } = await import(
  pathToFileURL(join(salida, 'datos.mjs')).href
);
const { coloresPorOferta } = await import(pathToFileURL(join(salida, 'colores.mjs')).href);
const demo = JSON.parse(readFileSync(join(aqui, '../demo/demo-recinto.json'), 'utf8'));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('colores: el escalón más caro sale más claro y el mismo precio repite color', () => {
  const m = coloresPorOferta(
    [
      { id: 'a', precio: 380 },
      { id: 'b', precio: 550 },
      { id: 'c', precio: 550 },
      { id: 'd', precio: 950 },
      { id: 'e', precio: 1200 },
    ],
    'oro'
  );
  assert.equal(m.get('b'), m.get('c'));
  const orden = ['a', 'b', 'd', 'e'].map((k) => lum(m.get(k)));
  assert.deepEqual(
    [...orden].sort((x, y) => x - y),
    orden
  );
  assert.equal(new Set(m.values()).size, 4);
});

test('colores: un color forzado manda y todo igual de caro no se queda sin color', () => {
  const m = coloresPorOferta(
    [
      { id: 'a', precio: 100, color: '#112233' },
      { id: 'b', precio: 100 },
    ],
    'oro'
  );
  assert.equal(m.get('a'), '#112233');
  assert.match(m.get('b'), /^#[0-9a-f]{6}$/i);
});

test('estados: las dos formas que manda el API y el JSON en texto', () => {
  assert.deepEqual(estadosDeInteractive({ statusBySeat: { s1: 'sold' } }), { s1: 'sold' });
  assert.deepEqual(
    estadosDeInteractive({ venue: [{ seats: [{ id: 's2', status: 'held' }, { id: 's3' }] }] }),
    { s2: 'held' }
  );
  assert.deepEqual(estadosDeInteractive(JSON.stringify({ statusBySeat: { s4: 'blocked' } })), {
    s4: 'blocked',
  });
  assert.deepEqual(estadosDeInteractive(null), {});
});

test('preparar: asientos, precios, estados y colores del recinto de demostración', () => {
  const p = preparar(demo, 'oro', null);
  assert.equal(p.asientos.length, 579);
  assert.equal(p.zonasCantidad, 6);
  const vendidos = p.asientos.filter((a) => a.status === 'sold').length;
  const apartados = p.asientos.filter((a) => a.status === 'held').length;
  assert.equal(
    vendidos,
    Object.values(demo.interactive.statusBySeat).filter((v) => v === 'sold').length
  );
  assert.ok(vendidos > 100 && apartados > 5);
  assert.ok(
    p.asientos.every((a) => a.price && a.price > 0),
    'todo asiento trae el precio de su zona'
  );
  assert.ok(new Set(p.asientos.map((a) => a.color)).size >= 3, 'las zonas se distinguen por color');
  const uno = p.asientos[0];
  const info = p.info.get(uno.id);
  assert.equal(info.etiqueta, uno.label);
  assert.equal(info.precio, uno.price);
});

test('preparar: resaltar una zona apaga las demás y se encuentra por oferta, zone o slug', () => {
  const base = preparar(demo, 'oro', null);
  const zona = demo.zonasPrecio.find((z) => z.zona === 'galeria-central');
  for (const clave of [zona.id, zona.zona, 'Galería Central']) {
    const r = preparar(demo, 'oro', clave);
    const dentro = r.asientos.filter((a) => a.section === 'Galería Central');
    const fuera = r.asientos.filter((a) => a.section !== 'Galería Central');
    assert.ok(dentro.length > 0);
    assert.ok(
      dentro.every((a, i) => a.color === base.asientos.find((b) => b.id === a.id).color),
      clave
    );
    assert.ok(
      fuera.every((a) => a.color !== base.asientos.find((b) => b.id === a.id).color),
      clave
    );
  }
  const sinResaltar = preparar(demo, 'oro', 'no-existe');
  assert.deepEqual(
    sinResaltar.asientos.map((a) => a.color),
    base.asientos.map((a) => a.color)
  );
});

test('preparar: acepta el mapa como texto JSON y sin zonas a la venta', () => {
  const p = preparar({ seatMap: JSON.stringify(demo.seatMap) }, 'oro', null);
  assert.equal(p.asientos.length, 579);
  assert.ok(p.asientos.every((a) => a.status === 'available'));
});

test(
  'el recinto grande de la base local, si está a la mano, se arma en menos de 3 s',
  { skip: !existsSync(process.env.BT_FIXTURE_GRANDE ?? '') },
  () => {
    const f = JSON.parse(readFileSync(process.env.BT_FIXTURE_GRANDE, 'utf8'));
    const e = f.evento;
    const t0 = Date.now();
    const p = preparar(
      {
        seatMap: e.seatMap.snapshotData,
        zonasPrecio: e.offers.map((o) => ({
          id: o.id,
          zona: o.zone,
          nombre: o.name,
          precio: Number(o.basePrice),
        })),
      },
      'oro',
      null
    );
    assert.ok(p.asientos.length > 10000);
    assert.ok(Date.now() - t0 < 3000);
  }
);

test('preparar: la pista de tierra llega al visor y solo vale dentro de un campo', () => {
  const con = (extra) => {
    const m = structuredClone(demo.seatMap);
    m.venue.stage = { x: 0, y: 0, width: 400, depth: 100, ...extra };
    return preparar({ seatMap: m }, 'oro', null).mapa.venue.stage;
  };
  assert.equal(con({ kind: 'field', surface: 'dirt' }).surface, 'dirt');
  // Escenario en medio de un ruedo (plaza de toros).
  assert.equal(con({ kind: 'stage', surface: 'dirt' }).surface, 'dirt');
  assert.equal(con({ kind: 'field', surface: 'hielo' }).surface, undefined);
  assert.equal(con({ kind: 'field' }).surface, undefined);
});
