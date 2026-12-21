#!/usr/bin/env node
/*
 * Empaqueta el visor 3D de la app (Android e iOS): `pnpm visor3d:movil`.
 *
 * Toma el visor de la web (`packages/venue-3d`) y lo deja como UN html + UN js + UN css, sin red, en:
 *   - apps/mobile-native/android/app/src/main/assets/visor3d/
 *   - apps/mobile-native/ios/Resources/Visor3D/
 * Se versiona lo generado (la compilación de las apps no corre Node), igual que los tokens y los íconos.
 *
 *   node build.mjs           genera y copia
 *   node build.mjs --check   falla si lo versionado no es lo que saldría de generar ahora (CI)
 *   node build.mjs --salida <carpeta>   arma el visor solo en esa carpeta (capturas y pruebas)
 *
 * No instala nada: usa el esbuild que ya trae el monorepo (node_modules/.pnpm/esbuild@…) y las librerías de
 * `packages/venue-3d/node_modules` (three, @react-three/*, postprocessing, react).
 */
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../..');
const check = process.argv.includes('--check');

// `--salida <carpeta>`: arma el visor solo ahí (para capturas y pruebas) y no toca lo versionado de las apps.
const iSalida = process.argv.indexOf('--salida');
const salidaLibre = iSalida > 0 ? resolve(process.argv[iSalida + 1] ?? '') : null;
if (salidaLibre && check) {
  console.error('--salida y --check no se combinan.');
  process.exit(2);
}
const salidas = salidaLibre
  ? [salidaLibre]
  : [
      resolve(raiz, 'apps/mobile-native/android/app/src/main/assets/visor3d'),
      resolve(raiz, 'apps/mobile-native/ios/Resources/Visor3D'),
    ];

function cargarEsbuild() {
  const intentos = [];
  try {
    return createRequire(join(raiz, 'package.json'))('esbuild');
  } catch (e) {
    intentos.push(String(e.message).split('\n')[0]);
  }
  const almacen = join(raiz, 'node_modules/.pnpm');
  const carpeta = existsSync(almacen)
    ? readdirSync(almacen)
        .filter((d) => /^esbuild@\d/.test(d))
        .sort()
        .pop()
    : null;
  if (carpeta)
    return createRequire(join(almacen, carpeta, 'package.json'))(
      join(almacen, carpeta, 'node_modules/esbuild')
    );
  console.error(
    'Falta esbuild en el monorepo (no se instala nada desde aquí). Intentos:',
    intentos.join(' | ')
  );
  process.exit(2);
}

const esbuild = cargarEsbuild();
const libs = join(raiz, 'packages/venue-3d/node_modules');
if (!existsSync(join(libs, 'three'))) {
  console.error(
    'Faltan las librerías de packages/venue-3d (three…): corre `pnpm install` primero.'
  );
  process.exit(2);
}
// troika-three-text (rótulos 3D) es dependencia de drei: se busca desde su carpeta real.
const drei = realpathSync(join(libs, '@react-three/drei'));
const troika = dirname(
  createRequire(join(drei, 'package.json')).resolve('troika-three-text/package.json')
);

const resultado = await esbuild.build({
  entryPoints: [join(aqui, 'src/main.tsx')],
  bundle: true,
  write: false,
  outdir: join(aqui, '.salida'),
  format: 'iife',
  platform: 'browser',
  // WebView de Android 7+ (Chrome ≥ 90 en la práctica) y WKWebView de iOS 15+.
  target: ['es2020', 'chrome90', 'safari15'],
  minify: true,
  legalComments: 'none',
  jsx: 'automatic',
  nodePaths: [libs],
  alias: {
    '@boletera/venue-3d': join(raiz, 'packages/venue-3d/src/index.ts'),
    // El visor usa troika a través de `troika-seguro.ts` (su `preloadFont` siempre termina); el verdadero queda como `-real`.
    'troika-three-text': join(aqui, 'src/troika-seguro.ts'),
    'troika-three-text-real': troika,
  },
  loader: { '.ttf': 'dataurl', '.module.css': 'local-css' },
  define: { 'process.env.NODE_ENV': '"production"' },
  // «'use client'» de los componentes de la web no significa nada aquí.
  logOverride: { 'unsupported-dynamic-import': 'silent', 'directive-in-bundle': 'silent' },
  logLevel: 'warning',
  metafile: true,
});

const archivos = new Map();
for (const f of resultado.outputFiles) {
  const nombre = f.path.endsWith('.css') ? 'visor3d.css' : 'visor3d.js';
  archivos.set(nombre, Buffer.from(f.contents));
}
if (!archivos.has('visor3d.js') || !archivos.has('visor3d.css')) {
  console.error('El empaquetado no produjo visor3d.js y visor3d.css:', [...archivos.keys()]);
  process.exit(1);
}
archivos.set(
  'index.html',
  Buffer.from(readFileSync(join(aqui, 'src/plantilla.html'), 'utf8').replace(/\r\n/g, '\n'))
);

const copias = new Set();
for (const m of Object.values(resultado.metafile.outputs)) {
  for (const entrada of Object.keys(m.inputs))
    if (entrada.includes('three@')) copias.add(entrada.split('node_modules/')[1]?.split('/')[0]);
}
if (copias.size > 1) console.warn('Aviso: más de una copia de three en el paquete →', [...copias]);

let distinto = false;
for (const salida of salidas) {
  for (const [nombre, contenido] of archivos) {
    const destino = join(salida, nombre);
    if (check) {
      if (!existsSync(destino) || !readFileSync(destino).equals(contenido)) {
        console.error(
          `✗ ${destino} no coincide con lo que se genera ahora. Corre: pnpm visor3d:movil`
        );
        distinto = true;
      }
    } else {
      mkdirSync(salida, { recursive: true });
      writeFileSync(destino, contenido);
    }
  }
}
if (check) {
  if (distinto) process.exit(1);
  console.log('✓ visor3d: lo versionado coincide con el empaquetado');
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
let crudo = 0;
let gz = 0;
let br = 0;
for (const [nombre, contenido] of archivos) {
  const g = gzipSync(contenido, { level: 9 }).length;
  const b = brotliCompressSync(contenido).length;
  crudo += contenido.length;
  gz += g;
  br += b;
  console.log(
    `${nombre.padEnd(14)} ${kb(contenido.length).padStart(10)}  gzip ${kb(g).padStart(9)}  brotli ${kb(b).padStart(9)}`
  );
}
console.log(
  `${'total'.padEnd(14)} ${kb(crudo).padStart(10)}  gzip ${kb(gz).padStart(9)}  brotli ${kb(br).padStart(9)}  (meta < 3 MB comprimido)`
);
if (gz > 3 * 1024 * 1024) {
  console.error('✗ El visor pasa de 3 MB comprimido.');
  process.exit(1);
}
