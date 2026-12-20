#!/usr/bin/env node
/*
 * Arma el recinto de demostración (Teatro con seis zonas, ~580 asientos) a partir de las respuestas reales del API:
 *   node pruebas/hacer-demo.mjs <evento.json> <interactive.json>
 * Escribe demo/demo-recinto.json (el de las pantallas de demostración y las pruebas) y el mismo texto como constante de
 * Swift en ios/BlackTicket/UI/Visor3D/Visor3DDemoDatos.swift (solo DEBUG), para que iOS no cargue un archivo de más.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const [rutaEvento, rutaInteractive] = process.argv.slice(2);
const evento = JSON.parse(readFileSync(rutaEvento, 'utf8'));
const interactive = JSON.parse(readFileSync(rutaInteractive, 'utf8'));
const mapa = evento.seatMap.snapshotData;

const QUEDAN = [
  'luneta-central',
  'luneta-izq',
  'luneta-der',
  'galeria-central',
  'palcos-1-centro',
  'palcos-2-centro',
];
const redondea = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const limpia = (o) => {
  if (Array.isArray(o)) return o.map(limpia);
  if (o && typeof o === 'object')
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, limpia(v)]));
  return redondea(o);
};

const secciones = mapa.sections
  .filter((s) => QUEDAN.includes(s.slug))
  .map((s) => ({ ...s, seats: s.seats.map(({ tier: _t, ...resto }) => resto) }));
const seatMap = limpia({ ...mapa, sections: secciones });

// Ocupación de demostración, siempre la misma: ~30 % vendido, algunos apartados, delante más lleno.
const estados = {};
let n = 0;
for (const s of secciones) {
  for (const a of s.seats) {
    n += 1;
    const fila = a.row.charCodeAt(0) - 65;
    if ((n * 7 + fila * 3) % 10 < (fila < 4 ? 5 : 2)) estados[a.id] = 'sold';
    else if (n % 31 === 0) estados[a.id] = 'held';
  }
}
const zonasPrecio = evento.offers
  .filter((o) => QUEDAN.includes(o.zone))
  .map((o) => ({
    id: o.id,
    zona: o.zone,
    nombre: o.name,
    precio: Number(o.basePrice),
    disponibles: o.remainingQuantity,
  }));

const demo = {
  titulo: 'Teatro Degollado · demostración',
  moneda: 'MXN',
  seatMap,
  interactive: { statusBySeat: estados },
  zonasPrecio,
};
mkdirSync(resolve(aqui, '../demo'), { recursive: true });
const texto = JSON.stringify(demo);
writeFileSync(resolve(aqui, '../demo/demo-recinto.json'), texto);

const swift = `#if DEBUG
// GENERADO por apps/mobile-native/visor3d/pruebas/hacer-demo.mjs: no editar a mano. Solo existe en compilaciones DEBUG.
// Recinto de demostración del visor 3D (teatro con seis zonas) para \`Visor3DDemoView\`.
enum Visor3DDemoDatos {
    static let json = #"""
${texto}
"""#
}
#endif
`;
const destinoSwift = resolve(aqui, '../../ios/BlackTicket/UI/Visor3D/Visor3DDemoDatos.swift');
mkdirSync(dirname(destinoSwift), { recursive: true });
writeFileSync(destinoSwift, swift);
console.log(
  'asientos',
  secciones.reduce((a, s) => a + s.seats.length, 0),
  'json',
  texto.length,
  'bytes'
);
