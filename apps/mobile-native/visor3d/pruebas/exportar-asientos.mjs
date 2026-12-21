#!/usr/bin/env node
/*
 * Exporta cada butaca de un recinto TAL COMO la coloca el visor (la misma cadena que corre en el teléfono: `preparar` de la app →
 * `layoutSeatsAuto` → proyección del motor → ajuste del dibujo realista), en METROS, para que otros programas (el casco y las
 * vistas 360 de Blender) calcen con el visor.
 *
 *   node pruebas/exportar-asientos.mjs [--recinto auditorio-metropolitano] [--prefijo metro] [--salida <archivo.json>]
 *
 * Qué significa cada número está en el LEEME.md que va junto al JSON (origen, ejes, escala, altura, rumbo).
 */
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const args = process.argv.slice(2);
const opcion = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const recinto = opcion('--recinto', 'auditorio-metropolitano');
const prefijo = opcion('--prefijo', undefined);
const salidaJson = resolve(opcion('--salida', join(aqui, '../.salida-fixtures', `asientos-${recinto}.json`)));

const almacen = join(raiz, 'node_modules/.pnpm');
const carpeta = readdirSync(almacen)
  .filter((d) => /^esbuild@\d/.test(d))
  .sort()
  .pop();
const esbuild = createRequire(join(almacen, carpeta, 'package.json'))(
  join(almacen, carpeta, 'node_modules/esbuild')
);

const tmp = join(aqui, '../.salida-fixtures');
mkdirSync(tmp, { recursive: true });
writeFileSync(
  join(tmp, 'entrada-exportar.ts'),
  [
    `export { generateRealVenue } from '../../../../packages/venue-engine/src/index';`,
    `export { preparar } from '../src/datos';`,
    `export { layoutSeatsAuto } from '../../../../packages/venue-3d/src/bowlLayout';`,
    `export { seatNumber } from '../../../../packages/venue-3d/src/seatNeighbor';`,
    ``,
  ].join('\n')
);
await esbuild.build({
  entryPoints: [join(tmp, 'entrada-exportar.ts')],
  bundle: true,
  outfile: join(tmp, 'exportar.mjs'),
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
  nodePaths: [join(raiz, 'packages/venue-3d/node_modules'), join(raiz, 'packages/venue-engine/node_modules')],
});
const { generateRealVenue, preparar, layoutSeatsAuto, seatNumber } = await import(
  pathToFileURL(join(tmp, 'exportar.mjs')).href
);

// 1. El mapa tal como lo entrega el generador del sistema (sin redondeos), con todo disponible.
const seatMap = generateRealVenue(recinto, prefijo ? { idPrefix: prefijo } : {});
const p = preparar({ seatMap, interactive: { statusBySeat: {} }, zonasPrecio: [] }, 'oro', null);
const venue = p.mapa.venue;

// 2. Lo mismo que hace `Venue3DViewer` con las butacas que le manda la app (main.tsx pasa venue.stage, aisles, …).
const colocado = layoutSeatsAuto(
  p.asientos.map((s) => ({ ...s })),
  {
    mode: 'published',
    stage: venue?.stage,
    aisles: venue?.aisles,
    obstacles: venue?.obstacles,
    stairs: venue?.stairs,
    exits: venue?.exits,
    furniture: venue?.furniture,
    focusPoints: venue?.focusPoints,
  }
);

// 3. Metros. `seatSize` es el paso entre butacas en unidades del mundo; una butaca real mide ≈ 0.5 m de paso.
const PASO_REAL_M = 0.5;
const PISO_PROYECCION = 0.16; // `projectTo3D` le suma 0.16 a toda altura; el visor realista lo resta (piso de la sala = 0).
const metro = colocado.seatSize / PASO_REAL_M; // unidades del mundo por metro
const r3 = (v) => Math.round(v * 1000) / 1000;
const grados = (rad) => r3((((rad * 180) / Math.PI) % 360 + 360) % 360);

const asientos = colocado.seats.map((s) => {
  const y = Math.max(0, s.py - PISO_PROYECCION);
  const fila = {
    id: s.id,
    seccion: s.section,
    fila: s.row,
    numero: seatNumber(s.label ?? '') ?? null,
    etiqueta: s.label,
    x: r3(s.px / metro),
    y: r3(y / metro),
    z: r3(s.pz / metro),
    rumbo: r3(s.rotY),
    rumboGrados: grados(s.rotY),
  };
  if (s.levelId) fila.nivel = s.levelId;
  if (s.rotX) fila.inclinacionX = r3(s.rotX);
  if (s.rotZ) fila.inclinacionZ = r3(s.rotZ);
  return fila;
});

const xs = asientos.map((a) => a.x);
const ys = asientos.map((a) => a.y);
const zs = asientos.map((a) => a.z);
const sp = colocado.stagePose;
const salida = {
  formato: 'asientos-visor v1',
  recinto,
  unidades: 'metros',
  generado: 'node apps/mobile-native/visor3d/pruebas/exportar-asientos.mjs',
  convencion: {
    sistema:
      'three.js del visor: derecho, Y arriba. +X a la derecha, +Y arriba. El escenario queda en −Z (el frente de la sala); el público se abre hacia +Z y las butacas miran a −Z.',
    origen:
      'centro del rectángulo que encierra a todas las butacas (en planta); y = 0 es el piso de la sala (nivel más bajo, el del frente de planta baja).',
    rumbo:
      'giro alrededor de Y, en radianes. rumbo = 0: la butaca mira a −Z. Mira hacia (−sin(rumbo), −cos(rumbo)) en (X, Z). Suma positiva = antihorario visto desde arriba.',
    alturaY:
      'y = nivel de la huella (el escalón) donde se asienta la butaca; el origen de la butaca está en el piso, al centro de su huella. Ojos sentado: y + 1.20 m.',
    aBlender:
      'X_b = x, Y_b = −z, Z_b = y (proceso propio, derecho). Con una butaca modelada mirando a +Y_b, su Euler Z (antihorario) = rumbo (rad).',
  },
  escala: {
    unidadesDelMundoPorMetro: Math.round(metro * 1e6) / 1e6,
    pasoEntreButacasUnidadesMundo: Math.round(colocado.seatSize * 1e6) / 1e6,
    pasoEntreButacasMetros: PASO_REAL_M,
    nota: 'x, y, z de cada butaca ya están divididos entre unidadesDelMundoPorMetro (metros).',
  },
  escenario: sp
    ? {
        x: r3(sp.x / metro),
        y: 0,
        z: r3(sp.z / metro),
        ancho: r3(sp.width / metro),
        fondo: r3(sp.depth / metro),
        alto: r3(sp.height / metro),
        rumboRad: r3(sp.rotation),
      }
    : null,
  limites: {
    x: [Math.min(...xs), Math.max(...xs)].map(r3),
    y: [Math.min(...ys), Math.max(...ys)].map(r3),
    z: [Math.min(...zs), Math.max(...zs)].map(r3),
  },
  total: asientos.length,
  asientos,
};
mkdirSync(dirname(salidaJson), { recursive: true });
writeFileSync(salidaJson, JSON.stringify(salida));
console.log(
  `${recinto}: ${asientos.length} butacas → ${salidaJson}\n  1 m = ${metro.toFixed(4)} u del mundo · x ${salida.limites.x} · y ${salida.limites.y} · z ${salida.limites.z}`
);
if (sp) console.log('  escenario', JSON.stringify(salida.escenario));
const niv = new Set(asientos.map((a) => a.nivel));
console.log('  niveles', [...niv].join(', '), '· secciones', new Set(asientos.map((a) => a.seccion)).size);
