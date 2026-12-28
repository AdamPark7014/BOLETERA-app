import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zoneFrame } from '../../../../packages/venue-3d/src/sceneControl.ts';

const escenario = { x: 0, z: -20 };
const lugares = [
  { x: 6, y: 1, z: 10 },
  { x: 7, y: 1, z: 10 },
];

/** Ángulo hacia abajo desde el ojo, en grados. */
const bajada = (ojo: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }) =>
  (Math.atan2(ojo.y - p.y, Math.hypot(p.x - ojo.x, p.z - ojo.z)) * 180) / Math.PI;

for (const [nombre, aspect] of [
  ['monitor', 16 / 9],
  ['teléfono', 0.5],
] as const) {
  test(`«Mejor lugar» (${nombre}): los lugares y el escenario caben en la misma toma`, () => {
    const p = zoneFrame(lugares, { stage: escenario, aspect, fov: 40, angle: 'stage', span: 60 });
    assert.ok(p);
    const centro = bajada(p.eye, p.lookAt);
    const lugar = bajada(p.eye, { x: 6.5, y: 1, z: 10 });
    const fondo = bajada(p.eye, { x: 0, y: 0, z: -20 });
    // Los lugares abajo del centro y el escenario arriba, los dos dentro del cuadro.
    assert.ok(lugar > centro && lugar - centro < p.fov / 2);
    assert.ok(fondo < centro && centro - fondo < p.fov / 2);
    // La cámara queda detrás de los lugares, no del lado del escenario.
    assert.ok(p.eye.z > 10);
  });
}
