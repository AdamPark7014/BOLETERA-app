// Pruebas de la elección del nivel «ligero» (GPU débil o por software), sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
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
  entryPoints: { gpu: join(aqui, '../src/gpu.ts') },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const { motivoGpuDebil } = await import(pathToFileURL(join(salida, 'gpu.mjs')).href);
const gpu = (renderer, memoriaGb = null) => motivoGpuDebil({ renderer, memoriaGb });

test('la GPU por software es débil (emulador sin aceleración, WebView sin GPU)', () => {
  assert.match(gpu('Google SwiftShader'), /por software/);
  assert.match(gpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), /por software/);
  assert.match(gpu('llvmpipe (LLVM 15.0.7, 256 bits)'), /por software/);
  assert.match(gpu('Apple Software Renderer'), /por software/);
  assert.match(gpu('Microsoft Basic Render Driver'), /por software/);
});

test('las GPU viejas o de gama baja son débiles', () => {
  assert.match(gpu('Mali-400 MP'), /gama baja/);
  assert.match(gpu('Mali-T720'), /gama baja/);
  assert.match(gpu('Adreno (TM) 306'), /gama baja/);
  assert.match(gpu('PowerVR SGX 544MP'), /gama baja/);
});

test('las GPU de hoy y el emulador con la GPU de la computadora NO son débiles', () => {
  assert.equal(gpu('Apple GPU'), null);
  assert.equal(gpu('Mali-G78'), null);
  assert.equal(gpu('Mali-G610 MC4'), null);
  assert.equal(gpu('Adreno (TM) 650'), null);
  assert.equal(gpu('Adreno (TM) 730'), null);
  assert.equal(gpu('Android Emulator OpenGL ES Translator (NVIDIA GeForce RTX 5060 Laptop GPU/PCIe/SSE2)'), null);
  assert.equal(gpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)'), null);
});

test('poca memoria también cuenta, y sin datos no se presume nada', () => {
  assert.match(gpu('Mali-G78', 2), /poca memoria/);
  assert.equal(gpu('Mali-G78', 4), null);
  assert.equal(gpu(null, null), null);
  assert.equal(gpu('', 0), null);
});
