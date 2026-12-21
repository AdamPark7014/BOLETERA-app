#!/usr/bin/env node
/**
 * Glifos de Taquilla, Puerta y Promotor del diseño v4 (Black Ticket, 21-12-2026).
 *
 * Aparte de `gen-iconos-v4.mjs` (que es de los agentes de comprador y administración): escribe SOLO sus propios archivos,
 *   res/drawable/v4e_gl_<nombre>_<peso>.xml     (nunca `ph_*`: el candado `iconos:movil` vigila esos)
 * a partir de los SVG de Phosphor 2.1.1 (MIT), igual que los `v4_gl_*`.
 *
 *   node apps/mobile-native/android/scripts/gen-glifos-equipo-v4.mjs --fuente <carpeta con los SVG de Phosphor>
 *   node apps/mobile-native/android/scripts/gen-glifos-equipo-v4.mjs --check
 *
 * La carpeta fuente es `package/assets` de `@phosphor-icons/core` o la plana de la maqueta
 * (`apps-2026-12-20/sistema-v4/fuente/phosphor`, archivos `<nombre>__<peso>.svg`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const DRAWABLE = join(resolve(aqui, '..'), 'app/src/main/res/drawable');

// [nombre Phosphor, peso]
const GLIFOS = [
  // Puerta
  ['door', 'regular'], ['door', 'bold'], ['identification-card', 'bold'], ['arrow-clockwise', 'bold'], ['phone-call', 'bold'],
  ['flashlight', 'regular'], ['keyboard', 'regular'], ['clock-counter-clockwise', 'regular'], ['speaker-high', 'regular'],
  ['qr-code', 'regular'], ['qr-code', 'fill'], ['pulse', 'regular'], ['pulse', 'bold'], ['cloud-slash', 'bold'],
  ['arrows-clockwise', 'bold'], ['warning', 'fill'], ['info', 'bold'], ['x-circle', 'fill'],
  // Taquilla
  ['package', 'regular'], ['package', 'fill'], ['calculator', 'regular'], ['calculator', 'fill'], ['hand-coins', 'regular'],
  ['hand-coins', 'bold'], ['scan', 'bold'], ['check-circle', 'bold'], ['receipt', 'regular'], ['user', 'bold'],
  // Promotor
  ['chart-line-up', 'regular'], ['chart-line-up', 'fill'], ['chart-line-up', 'bold'], ['share-network', 'bold'], ['download-simple', 'bold'],
];

const args = process.argv.slice(2);
const COMPROBAR = args.includes('--check');
const iF = args.indexOf('--fuente');
const FUENTE = iF >= 0 ? resolve(args[iF + 1] ?? '') : null;
const fallar = (m) => { console.error(`\n✗ glifos del equipo v4: ${m}`); process.exit(1); };
const archivo = (n, peso) => join(DRAWABLE, `v4e_gl_${n.replace(/-/g, '_')}_${peso}.xml`);

function leerGlifo(nombre, peso) {
  const candidatos = [
    join(FUENTE, `${nombre}__${peso}.svg`),
    join(FUENTE, peso, peso === 'regular' ? `${nombre}.svg` : `${nombre}-${peso}.svg`),
    join(FUENTE, 'assets', peso, peso === 'regular' ? `${nombre}.svg` : `${nombre}-${peso}.svg`),
  ];
  const ruta = candidatos.find(existsSync);
  if (!ruta) fallar(`falta el glifo ${nombre} (${peso}) en ${FUENTE}`);
  const svg = readFileSync(ruta, 'utf8');
  const trazos = [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
  if (trazos.length === 0 || /<(circle|rect|line|polygon|polyline|ellipse)\b/.test(svg)) fallar(`${nombre}: el SVG no es de trazos simples`);
  return trazos.join('');
}

const xml = (n, peso, d) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Phosphor Icons 2.1.1 (MIT) · ${peso}. Glifo «${n}» de Taquilla, Puerta y Promotor (diseño v4). GENERADO por android/scripts/gen-glifos-equipo-v4.mjs: no editar a mano. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="256"
    android:viewportHeight="256">
    <path
        android:fillColor="#FF000000"
        android:pathData="${d}" />
</vector>
`;

if (COMPROBAR) {
  for (const [n, peso] of GLIFOS) if (!existsSync(archivo(n, peso))) fallar(`falta ${archivo(n, peso)}`);
  console.log(`✓ glifos del equipo v4: ${GLIFOS.length}`);
  process.exit(0);
}
if (!FUENTE) fallar('pasa --fuente <carpeta con los SVG de Phosphor>');
mkdirSync(DRAWABLE, { recursive: true });
for (const [n, peso] of GLIFOS) writeFileSync(archivo(n, peso), xml(n, peso, leerGlifo(n, peso)));
console.log(`✓ glifos del equipo v4: ${GLIFOS.length} escritos`);
