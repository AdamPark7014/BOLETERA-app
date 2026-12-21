// Pruebas del escenario del dibujo realista, sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
//  - quién sale en el escenario según la categoría del evento (`elencoCategoria.ts`);
//  - la corrección de la convergencia vertical de la vista general (`proyeccionVertical.ts`): la pantalla deja de salir en trapecio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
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
  entryPoints: {
    elencoCategoria: join(raiz, 'packages/venue-3d/src/elencoCategoria.ts'),
    proyeccionVertical: join(raiz, 'packages/venue-3d/src/proyeccionVertical.ts'),
  },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const { elencoDeCategoria, tipoDeRecinto, BUTACAS_ARENA } = await import(
  pathToFileURL(join(salida, 'elencoCategoria.mjs')).href
);
const { correccionDe, proyeccionCorregida } = await import(
  pathToFileURL(join(salida, 'proyeccionVertical.mjs')).href
);

test('elenco: música con el elenco musical; comedia con micrófono y banco; todo lo demás, escenario vacío', () => {
  for (const c of ['MUSIC', 'music', 'Música', 'FESTIVAL', 'Concierto'])
    assert.equal(elencoDeCategoria(c), 'musica', c);
  for (const c of ['COMEDY', 'STANDUP', 'Stand-up', 'comedia', 'Comedia en vivo'])
    assert.equal(elencoDeCategoria(c), 'comedia', c);
  for (const c of [
    'SPORTS',
    'THEATER',
    'CONFERENCE',
    'WORKSHOP',
    'FAMILY',
    'CINEMA',
    'OTHER',
    'deportes',
    'Lucha libre',
  ])
    assert.equal(elencoDeCategoria(c), 'ninguno', c);
});

test('elenco: sin categoría o con datos raros nunca inventa un piano', () => {
  for (const c of [undefined, null, '', '   ', 42, {}, []])
    assert.equal(elencoDeCategoria(c), 'ninguno', String(c));
});

test('recinto: arena con más de 9,000 butacas o con cancha; sala con menos', () => {
  assert.equal(tipoDeRecinto(5634, 'stage'), 'sala');
  assert.equal(tipoDeRecinto(1027, 'stage'), 'sala');
  assert.equal(tipoDeRecinto(BUTACAS_ARENA + 1, 'stage'), 'arena');
  assert.equal(tipoDeRecinto(22300, 'stage'), 'arena');
  assert.equal(tipoDeRecinto(100, 'field'), 'arena');
});

// --- cámara a la altura del ojo, inclinada hacia abajo, mirando una pared vertical (la pantalla) a 40 m
const DEG = Math.PI / 180;
function perspectiva(fovV, aspecto, n = 0.1, f = 500) {
  const t = Math.tan(fovV / 2);
  // columnas (como three)
  return [
    1 / (t * aspecto),
    0,
    0,
    0,
    0,
    1 / t,
    0,
    0,
    0,
    0,
    -(f + n) / (f - n),
    -1,
    0,
    0,
    (-2 * f * n) / (f - n),
    0,
  ];
}
function proyecta(P, e) {
  const [x, y, z] = e;
  const cx = P[0] * x + P[4] * y + P[8] * z + P[12];
  const cy = P[1] * x + P[5] * y + P[9] * z + P[13];
  const cw = P[3] * x + P[7] * y + P[11] * z + P[15];
  return [cx / cw, cy / cw];
}
function aOjo(w, inclinacion) {
  // cámara en el origen, mirando hacia −z del mundo e inclinada `inclinacion` hacia abajo
  const fw = [0, -Math.sin(inclinacion), -Math.cos(inclinacion)];
  const up = [0, Math.cos(inclinacion), -Math.sin(inclinacion)];
  return [w[0], w[0] * 0 + w[1] * up[1] + w[2] * up[2], -(w[1] * fw[1] + w[2] * fw[2])];
}
const ancho = (P, incl, x, yAlto, yBajo, z) => {
  const [a] = proyecta(P, aOjo([x, yAlto, z], incl));
  const [b] = proyecta(P, aOjo([x, yBajo, z], incl));
  return { arriba: a, abajo: b };
};

test('convergencia vertical: sin corregir la pantalla sale en trapecio; con la corrección sus lados quedan casi paralelos', () => {
  const fovV = 62 * DEG;
  const P = perspectiva(fovV, 0.46);
  const incl = 24 * DEG;
  // borde derecho de una pantalla de 14 m de ancho y 6 m de alto, a 40 m
  const sin = ancho(P, incl, 7, 3, -3, -40);
  assert.ok(
    sin.arriba - sin.abajo > 0.04,
    `sin corregir debería abrirse arriba: ${sin.arriba} vs ${sin.abajo}`
  );
  const Pc = proyeccionCorregida(P, incl, fovV, 1);
  const con = ancho(Pc, incl, 7, 3, -3, -40);
  assert.ok(
    Math.abs(con.arriba - con.abajo) < 0.004,
    `corregida debería quedar vertical: ${con.arriba} vs ${con.abajo}`
  );
  // con 0.85 queda casi recta (el trapecio se reduce a una décima o menos)
  const P85 = proyeccionCorregida(P, incl, fovV, 0.85);
  const c85 = ancho(P85, incl, 7, 3, -3, -40);
  assert.ok(
    Math.abs(c85.arriba - c85.abajo) < Math.abs(sin.arriba - sin.abajo) * 0.2,
    `${c85.arriba - c85.abajo}`
  );
});

test('convergencia vertical: lo que estaba al centro del cuadro sigue en el centro (no se corre la imagen)', () => {
  const fovV = 55 * DEG;
  const P = perspectiva(fovV, 0.46);
  const incl = 20 * DEG;
  const centro = [0, -Math.sin(incl) * 60, -Math.cos(incl) * 60];
  const [x0, y0] = proyecta(P, aOjo(centro, incl));
  assert.ok(Math.abs(x0) < 1e-9 && Math.abs(y0) < 1e-9);
  const [x1, y1] = proyecta(proyeccionCorregida(P, incl, fovV, 0.85), aOjo(centro, incl));
  assert.ok(Math.abs(x1) < 1e-9 && Math.abs(y1) < 1e-6, `${x1}, ${y1}`);
});

test('convergencia vertical: sin inclinación o desde arriba no toca la proyección', () => {
  const P = perspectiva(50 * DEG, 0.5);
  assert.deepEqual(proyeccionCorregida(P, 0, 50 * DEG, 0.85), P);
  assert.equal(correccionDe(0, 0.85), 0);
  assert.equal(correccionDe(-5, 0.85), 0);
  assert.ok(correccionDe(20, 0.85) > 0.84);
  assert.ok(correccionDe(40, 0.85) < correccionDe(28, 0.85));
  assert.equal(correccionDe(60, 0.85), 0);
  assert.equal(correccionDe(Number.NaN, 0.85), 0);
});

test('la bandera realista queda apagada por omisión (la encienden web e iPhone desde su lado)', () => {
  const main = readFileSync(join(aqui, '../src/main.tsx'), 'utf8');
  // Estado inicial y lectura de `cargar`: sin `realista` en los datos, el dibujo de siempre.
  assert.match(main, /\n\s*realista: false,/);
  assert.match(main, /realista: datos\.realista \?\? false/);
  // Y el ligero (poca GPU o memoria) siempre cae al dibujo de siempre aunque la app lo pida.
  assert.match(main, /realista=\{e\.realista && !e\.ligero\}/);
  const viewer = readFileSync(
    join(aqui, '../../../../packages/venue-3d/src/Venue3DViewer.tsx'),
    'utf8'
  );
  assert.match(viewer, /realista = false,/);
});
