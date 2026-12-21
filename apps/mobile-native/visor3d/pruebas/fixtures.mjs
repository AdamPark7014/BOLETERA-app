#!/usr/bin/env node
/*
 * Arma los recintos de prueba del visor con los MISMOS generadores del plano que usa el sistema (`@boletera/venue-engine`):
 *
 *   node pruebas/fixtures.mjs            →  .salida-fixtures/<nombre>.json (se ignora en Git; se vuelve a generar)
 *
 * metropolitano  Auditorio Metropolitano (5,634), recinto de referencia
 * auditorio  Auditorio GNP, concierto (7,500)        arena   Arena Monterrey, deportes (17,599)
 * teatro     Teatro Degollado (1,027)                chico   teatro de 138 asientos
 * pista      Arena CDMX, concierto con pista general (22,300)
 *
 * Cada archivo trae `{ titulo, moneda, seatMap, interactive, zonasPrecio }` (lo que manda la app al visor). La ocupación es
 * siempre la misma (≈ 38 % vendido, algunos apartados, más lleno delante) para que las capturas se puedan comparar.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const salida = join(aqui, '../.salida-fixtures');

function cargarEsbuild() {
  try {
    return createRequire(join(raiz, 'package.json'))('esbuild');
  } catch {
    const almacen = join(raiz, 'node_modules/.pnpm');
    const carpeta = readdirSync(almacen)
      .filter((d) => /^esbuild@\d/.test(d))
      .sort()
      .pop();
    return createRequire(join(almacen, carpeta, 'package.json'))(
      join(almacen, carpeta, 'node_modules/esbuild')
    );
  }
}

mkdirSync(salida, { recursive: true });
const entrada = join(salida, 'entrada.ts');
writeFileSync(
  entrada,
  `export { generateRealVenue, generateLayoutTemplate } from '../../../../packages/venue-engine/src/index';\n`
);
const esbuild = cargarEsbuild();
const motor = join(salida, 'motor.mjs');
await esbuild.build({
  entryPoints: [entrada],
  bundle: true,
  outfile: motor,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
  nodePaths: [join(raiz, 'packages/venue-engine/node_modules')],
});
const { generateRealVenue, generateLayoutTemplate } = await import(pathToFileURL(motor).href);

const RECINTOS = {
  // El recinto de referencia (abanico frontal de 5,634 butacas); Blender construye su casco y sus vistas 360 sobre este plano.
  metropolitano: () => generateRealVenue('auditorio-metropolitano'),
  auditorio: () => generateRealVenue('auditorio-gnp-concierto', { idPrefix: 'aud' }),
  arena: () => generateRealVenue('arena-monterrey-deportes', { idPrefix: 'are' }),
  teatro: () => generateRealVenue('teatro-degollado', { idPrefix: 'tea' }),
  pista: () => generateRealVenue('arena-cdmx-concierto', { idPrefix: 'pis' }),
  chico: () => generateLayoutTemplate('theater', { capacity: 138, idPrefix: 'chi' }),
};

const redondea = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const limpia = (o) => {
  if (Array.isArray(o)) return o.map(limpia);
  if (o && typeof o === 'object')
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, limpia(v)]));
  return redondea(o);
};

for (const [nombre, hacer] of Object.entries(RECINTOS)) {
  const crudo = hacer();
  const seatMap = limpia(crudo);
  const estados = {};
  let n = 0;
  let total = 0;
  const zonasPrecio = [];
  seatMap.sections.forEach((s, i) => {
    const filas = [...new Set((s.seats ?? []).map((a) => a.row))];
    const libres = [];
    for (const a of s.seats ?? []) {
      n += 1;
      total += 1;
      const fila = Math.max(0, filas.indexOf(a.row));
      const delante = 1 - fila / Math.max(1, filas.length);
      if ((n * 7 + fila * 3) % 100 < 18 + 40 * delante) estados[a.id] = 'sold';
      else if (n % 31 === 0) estados[a.id] = 'held';
      else libres.push(a.id);
    }
    zonasPrecio.push({
      id: `of-${s.slug ?? s.id}`,
      zona: s.slug ?? s.id,
      nombre: s.name,
      precio: 380 + ((i * 37) % 9) * 260 + (s.seats?.length ? 0 : 200),
      disponibles: s.seats?.length ? libres.length : (s.capacity ?? 0),
    });
  });
  writeFileSync(
    join(salida, `${nombre}.json`),
    JSON.stringify({
      titulo: nombre,
      moneda: 'MXN',
      seatMap,
      interactive: { statusBySeat: estados },
      zonasPrecio,
    })
  );
  console.log(nombre.padEnd(10), String(total).padStart(6), 'asientos', seatMap.sections.length, 'secciones');
}
