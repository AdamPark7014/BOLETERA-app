// Pruebas de la «vista desde tu asiento» (hacia dónde mira la cámara), sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
// El módulo vive en el paquete compartido (`packages/venue-3d/src/seatViewAim.ts`): el mismo cálculo corre en la web, en
// Android y en iPhone (las apps llevan el visor empaquetado con `pnpm visor3d:movil`).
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
  entryPoints: { vistaAsiento: join(raiz, 'packages/venue-3d/src/seatViewAim.ts') },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const {
  aimSeatView,
  aimSeatViewRealista,
  seatViewPitchBias,
  seatViewMaxPolar,
  SEAT_AIM_MAX_BIAS_FRACTION,
  RESPALDO_FRACCION,
  CABECEO_MIN,
} = await import(pathToFileURL(join(salida, 'vistaAsiento.mjs')).href);

const DEG = Math.PI / 180;
const pitchDe = (ojo, punto) =>
  Math.atan2(punto.y - ojo.y, Math.hypot(punto.x - ojo.x, punto.z - ojo.z)) / DEG;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Un recinto como los reales: escenario en el origen a 1 m de altura de la mirada, asientos a 12–20 de distancia.
const escenario = { x: 0, y: 1.1, z: 0 };
const ojoNivel300 = { x: 3, y: 9.5, z: 22 }; // grada alta, al fondo
const ojoPiso = { x: 0, y: 1.5, z: 9 }; // platea, casi a la altura del escenario

test('nivel alto con cuadro vertical de teléfono: el borde de arriba del cuadro queda cerca del horizonte, no en el techo', () => {
  const vfov = 78; // el máximo al que `fitFov` abre el cuadro en un teléfono parado
  const antes = pitchDe(ojoNivel300, escenario);
  const mira = aimSeatView(ojoNivel300, escenario, vfov);
  const despues = pitchDe(ojoNivel300, mira);
  assert.ok(antes < -12, `el escenario está bien abajo del ojo (${antes.toFixed(1)}°)`);
  assert.ok(despues < antes, 'la mirada baja');
  const bordeAntes = antes + vfov / 2;
  const bordeDespues = despues + vfov / 2;
  assert.ok(
    bordeAntes > 15,
    `antes el cuadro mostraba ${bordeAntes.toFixed(1)}° sobre el horizonte (techo)`
  );
  assert.ok(bordeDespues < bordeAntes, 'ahora muestra menos techo');
  assert.ok(bordeDespues <= 12, `queda cerca del horizonte (${bordeDespues.toFixed(1)}°)`);
});

test('el escenario sigue completo dentro del cuadro después de bajar la mirada', () => {
  for (const vfov of [30, 45, 60, 78]) {
    const mira = aimSeatView(ojoNivel300, escenario, vfov);
    const bajada = pitchDe(ojoNivel300, mira);
    const haciaEscenario = pitchDe(ojoNivel300, escenario);
    // El escenario queda a no más del 70 % de media pantalla del centro (con margen para sus bordes).
    const desvio = Math.abs(haciaEscenario - bajada);
    assert.ok(
      desvio <= (vfov / 2) * 0.7,
      `vfov ${vfov}: el escenario está a ${desvio.toFixed(1)}° del centro`
    );
  }
});

test('la bajada nunca pasa del tope (20 % del campo de visión) ni cambia la dirección a los lados ni la distancia', () => {
  for (const vfov of [30, 55, 78]) {
    for (const ojo of [ojoNivel300, { x: -10, y: 12, z: 18 }, { x: 14, y: 6, z: -9 }]) {
      const mira = aimSeatView(ojo, escenario, vfov);
      const bajada = pitchDe(ojo, escenario) - pitchDe(ojo, mira);
      assert.ok(bajada >= -1e-9, 'nunca sube la mirada');
      assert.ok(
        bajada <= SEAT_AIM_MAX_BIAS_FRACTION * vfov + 1e-9,
        `bajada ${bajada.toFixed(2)}° > tope`
      );
      const rumboAntes = Math.atan2(escenario.x - ojo.x, escenario.z - ojo.z);
      const rumboDespues = Math.atan2(mira.x - ojo.x, mira.z - ojo.z);
      assert.ok(Math.abs(rumboAntes - rumboDespues) < 1e-9, 'el rumbo no cambia');
      assert.ok(
        Math.abs(dist(ojo, mira) - dist(ojo, escenario)) < 1e-9,
        'la distancia de mira no cambia'
      );
    }
  }
});

test('asiento de piso (escenario casi a la altura del ojo): no se toca nada', () => {
  const mira = aimSeatView(ojoPiso, escenario, 78);
  assert.deepEqual(mira, escenario);
  assert.equal(seatViewPitchBias(-2, 78), 0);
  assert.equal(seatViewPitchBias(0, 78), 0);
  assert.equal(seatViewPitchBias(15, 78), 0, 'escenario más alto que el ojo');
});

test('cuadro horizontal angosto (campo de visión chico) no necesita bajar: sin techo en el cuadro', () => {
  const vfov = 26; // arriba (fondo del recinto): se cierra hasta 24°
  const antes = pitchDe(ojoNivel300, escenario);
  assert.ok(antes + vfov / 2 < 10 + 1e-9 || seatViewPitchBias(antes, vfov) >= 0);
  const mira = aimSeatView({ x: 0, y: 4, z: 14 }, escenario, 26);
  const p = pitchDe({ x: 0, y: 4, z: 14 }, mira);
  assert.ok(p + 13 <= 11, 'el borde de arriba no pasa de unos 10° sobre el horizonte');
});

test('la mirada final nunca sube cuando el asiento está más alto: entre más abajo el escenario, más abajo se mira', () => {
  let anterior = Infinity;
  for (const inclinacion of [-3, -5, -8, -12, -18, -25, -40]) {
    const final = inclinacion - seatViewPitchBias(inclinacion, 78);
    assert.ok(
      final <= anterior + 1e-9,
      `${inclinacion}°: mira a ${final} y antes miraba a ${anterior}`
    );
    anterior = final;
  }
  // Y la corrección se apaga sola cuando el horizonte ya está arriba del cuadro (no sobre-corrige).
  assert.equal(seatViewPitchBias(-40, 78), 0);
  assert.ok(seatViewPitchBias(-12, 78) > 0);
});

test('datos raros no rompen la cámara: NaN, campo de visión 0, ojo justo sobre el escenario', () => {
  assert.equal(seatViewPitchBias(Number.NaN, 78), 0);
  assert.equal(seatViewPitchBias(-20, 0), 0);
  assert.equal(seatViewPitchBias(-20, Number.NaN), 0);
  const sobre = { x: 0, y: 10, z: 0 };
  assert.deepEqual(aimSeatView(sobre, escenario, 78), escenario);
});

test('tope de mirar hacia abajo: el de siempre y, si el comprador arranca más abajo, un poco más allá (nunca pasa de 0.8π)', () => {
  const base = Math.PI * 0.7;
  assert.equal(seatViewMaxPolar(-20), base);
  assert.equal(seatViewMaxPolar(0), base);
  assert.equal(seatViewMaxPolar(Number.NaN), base);
  const profundo = seatViewMaxPolar(-41);
  assert.ok(profundo > base && profundo <= Math.PI * 0.8, 'abre el tope');
  // El ángulo polar de la mirada inicial (π/2 − inclinación) cabe dentro del tope con holgura.
  assert.ok(Math.PI / 2 + 41 * DEG < profundo);
  assert.equal(seatViewMaxPolar(-80), Math.PI * 0.8);
});

test('realista sentado: el borde de arriba del respaldo de enfrente queda a la fracción RESPALDO_FRACCION del cuadro (no a la mitad)', () => {
  const ojo = { x: 0, y: 3, z: 20 };
  const escenario = { x: 0, y: 1.4, z: -33 };
  for (const [vfov, respaldo] of [
    [46, 12],
    [62, 14],
    [70, 18],
  ]) {
    const mira = aimSeatViewRealista(ojo, escenario, vfov, respaldo);
    const cabeceo = pitchDe(ojo, mira);
    // Ángulo del borde del respaldo respecto al eje de la cámara (hacia abajo) y su altura en el cuadro (−1 abajo, +1 arriba).
    const abajoDelEje = cabeceo + respaldo;
    const ndc = -Math.tan(abajoDelEje * DEG) / Math.tan((vfov / 2) * DEG);
    const desdeAbajo = (ndc + 1) / 2;
    assert.ok(Math.abs(desdeAbajo - RESPALDO_FRACCION) < 0.01, `vfov ${vfov}: ${desdeAbajo}`);
    assert.ok(cabeceo >= CABECEO_MIN - 1e-9 && cabeceo <= 18 + 1e-9);
  }
});

test('realista sentado: sin respaldo adelante mira 3° sobre el horizonte, a la misma dirección y distancia horizontal', () => {
  const ojo = { x: 5, y: 2, z: 10 };
  const escenario = { x: -4, y: 0, z: -30 };
  const mira = aimSeatViewRealista(ojo, escenario, 60, undefined);
  assert.ok(Math.abs(pitchDe(ojo, mira) - 3) < 1e-6);
  const rumbo = (p) => Math.atan2(p.x - ojo.x, p.z - ojo.z);
  assert.ok(Math.abs(rumbo(mira) - rumbo(escenario)) < 1e-9);
});

test('realista sentado: con un respaldo muy alto o muy bajo el cabeceo queda dentro de −5° y 18°; datos raros no rompen', () => {
  const ojo = { x: 0, y: 2, z: 0 };
  const escenario = { x: 0, y: 1, z: -30 };
  assert.ok(pitchDe(ojo, aimSeatViewRealista(ojo, escenario, 60, 70)) >= CABECEO_MIN - 1e-9);
  assert.ok(pitchDe(ojo, aimSeatViewRealista(ojo, escenario, 60, -40)) <= 18 + 1e-9);
  const raro = aimSeatViewRealista(ojo, escenario, Number.NaN, 24);
  assert.ok(Number.isFinite(raro.x) && Number.isFinite(raro.y) && Number.isFinite(raro.z));
  assert.deepEqual(aimSeatViewRealista(ojo, ojo, 60, 24), ojo);
});
