#!/usr/bin/env node
/*
 * Falla si el script `test` de algún paquete del workspace compila.
 *
 * Por qué: turbo corre `<paquete>#build` y `<paquete>#test` en paralelo cuando otra tarea pide ese build; si la
 * prueba también compila, dos `tsc` escriben `dist` a la vez y la prueba puede leer un archivo recién vaciado.
 * Pasó dos veces (venue-engine, 2e9274b0; payments y shared, 9de49633). La prueba debe depender de su build en
 * turbo.json (`"<paquete>#test": { "dependsOn": ["build"] }`), no compilar ella misma.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const compila = /(^|[\s;&|(])(tsc|nest build|next build|vite build|(pnpm|npm|yarn)( run)? build|turbo( run)? build)(?=$|[\s;&|)])/;

const fallas = [];
for (const grupo of ['apps', 'packages']) {
  const dir = join(raiz, grupo);
  if (!existsSync(dir)) continue;
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre, 'package.json');
    if (!existsSync(ruta)) continue;
    const test = JSON.parse(readFileSync(ruta, 'utf8')).scripts?.test;
    if (typeof test === 'string' && compila.test(test)) fallas.push(`${grupo}/${nombre}: "${test}"`);
  }
}

if (fallas.length) {
  console.error('Estos scripts `test` compilan; quita la compilación y declara en turbo.json que la prueba espera su build:');
  for (const f of fallas) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('Ningún script `test` compila.');
