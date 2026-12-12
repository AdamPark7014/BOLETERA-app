#!/usr/bin/env node
/**
 * Exporta un recinto real a JSON en metros para renderizarlo fuera del navegador (Blender).
 * Uso: node scripts/export-escena-3d.cjs <recinto> <salida.json> [vendido 0..1]
 * Ejemplo: node scripts/export-escena-3d.cjs arena-cdmx-concierto C:/tmp/arena.json 0.55
 *
 * Usa la misma proyección que el visor 3D (`projectTo3D`), así que lo que sale en el render es lo
 * que ve el comprador: mismas butacas, mismo giro, mismo escenario. Compilar antes (`pnpm build`).
 */
const fs = require('node:fs');
const {
  generateRealVenue,
  resolveGeometry,
  projectTo3D,
  REAL_VENUES,
  REAL_VENUE_UNITS_PER_METER,
} = require('../dist/index.js');

const [id, out, soldArg = '0.5'] = process.argv.slice(2);
if (!id || !out) {
  console.error('Uso: export-escena-3d.cjs <recinto> <salida.json> [vendido]');
  console.error('Recintos: ' + REAL_VENUES.map((v) => v.id).join(', '));
  process.exit(2);
}
const sold = Math.min(0.95, Math.max(0, Number(soldArg) || 0));
const map = generateRealVenue(id);
const all = map.sections.flatMap((s) => s.seats);
const xs = all.map((s) => s.x);
const ys = all.map((s) => s.y);
const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
const U = REAL_VENUE_UNITS_PER_METER;
// worldSpan en metros: 1 unidad de Blender = 1 m.
const scene = projectTo3D(resolveGeometry(map), { worldSpan: span / U, maxSeats: 200000 });
const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const k = 1 / U;

// Vendido en grupos de 2 a 4 seguidos, como una venta real (misma idea que la siembra demo).
let h = 2166136261;
for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
const rnd = () => {
  h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^= h >>> 16) >>> 0) / 4294967296;
};
const taken = new Array(scene.seats.length).fill(false);
for (let i = 0; i < taken.length; ) {
  if (rnd() < sold) {
    const run = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < run && i < taken.length; j++) taken[i++] = true;
  } else i += 1 + Math.floor(rnd() * 4);
}

const r = (n) => Math.round(n * 1000) / 1000;
const payload = {
  venue: id,
  name: REAL_VENUES.find((v) => v.id === id)?.name ?? id,
  seatSize: r(scene.seatSize ?? 0.5),
  stage: scene.stage
    ? {
        x: r(scene.stage.x),
        z: r(scene.stage.z),
        width: r(scene.stage.width),
        depth: r(scene.stage.depth),
        height: r(scene.stage.height),
        kind: map.venue?.stage?.kind ?? 'stage',
      }
    : null,
  // [x, y, z, giro, color, ocupada]
  seats: scene.seats.map((s, i) => [
    r(s.px),
    r(s.py),
    r(s.pz),
    r(s.rotY),
    s.color,
    taken[i] ? 1 : 0,
  ]),
  // Zonas de pie (pista): polígono en metros y aforo.
  ga: map.sections
    .filter((s) => s.seats.length === 0 && s.shape?.points?.length)
    .map((s) => ({
      name: s.name,
      capacity: s.capacity ?? 0,
      color: s.color,
      points: s.shape.points.map(([x, y]) => [r((x - cx) * k), r((y - cy) * k)]),
    })),
};
fs.writeFileSync(out, JSON.stringify(payload));
console.log(
  `${id}: ${payload.seats.length} butacas (${taken.filter(Boolean).length} ocupadas), ` +
    `${payload.ga.length} zona(s) de pie → ${out}`
);
