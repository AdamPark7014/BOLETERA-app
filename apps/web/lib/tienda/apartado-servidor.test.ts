import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consultarApartado,
  leerEstadoApartado,
  leerRenovacion,
  vigiaDeRenovacion,
  type Renovacion,
} from './apartado-servidor.ts';

const AHORA = Date.parse('2026-12-25T18:00:00.000Z');

test('el apartado vivo pone el reloj con lo que dice el servidor', () => {
  assert.deepEqual(leerEstadoApartado(200, { ttlSeconds: 90 }, AHORA), {
    tipo: 'vivo',
    expiresAt: '2026-12-25T18:01:30.000Z',
  });
});

test('vencido solo si el servidor lo dice; un API anterior (404) deja el reloj como iba', () => {
  assert.equal(leerEstadoApartado(409, { code: 'HOLD_EXPIRED' }, AHORA).tipo, 'vencido');
  for (const [status, body] of [
    [404, { message: 'Cannot GET /api/v1/inventory/holds/status' }],
    [409, { code: 'HOLD_CONVERTED' }],
    [409, { code: 'HOLD_NOT_YOURS' }],
    [500, null],
    [200, { otra: 'cosa' }],
  ] as const) {
    assert.equal(leerEstadoApartado(status, body, AHORA).tipo, 'sin-respuesta', `${status}`);
  }
});

test('sin señal no vence nada', async () => {
  const sinRed = (async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  assert.deepEqual(await consultarApartado('http://api/x', {}, sinRed), { tipo: 'sin-respuesta' });
});

const MIN = 60_000;

/** Corre el reloj segundo a segundo desde `AHORA` hasta que vence, con la persona tocando solo en `toques`. */
async function correr(o: {
  toques?: number[];
  dura?: number;
  respuestas?: Renovacion[];
  enPantalla?: boolean;
}) {
  let ahora = AHORA;
  let vence = AHORA + (o.dura ?? 15 * MIN);
  const pedidas: number[] = [];
  const avisos: string[] = [];
  const vigia = vigiaDeRenovacion({
    ahora: () => ahora,
    vence: () => vence,
    enPantalla: () => o.enPantalla ?? true,
    renovar: async () => {
      pedidas.push(ahora - AHORA);
      return o.respuestas?.shift() ?? { tipo: 'sin-respuesta' };
    },
    alRenovar: (nuevo) => {
      vence = Date.parse(nuevo);
      avisos.push('renovado');
    },
    alVencer: () => avisos.push('vencido'),
  });
  for (; ahora <= vence; ahora += 1000) {
    if (o.toques?.includes(ahora - AHORA)) vigia.huboActividad();
    await vigia.latido();
  }
  return { pedidas, avisos, duro: vence - AHORA };
}

test('con la pestaña abierta sin uso no se renueva: el reloj corre hasta vencer', async () => {
  assert.deepEqual((await correr({})).pedidas, []);
  // Llenó sus datos al entrar y se fue: a los 13 minutos ya no cuenta como activa.
  const r = await correr({ toques: [0, 30_000, 60_000] });
  assert.deepEqual(r.pedidas, []);
  assert.equal(r.duro, 15 * MIN);
});

test('quien sigue en el pago se renueva cuando quedan 2 minutos, y si deja de usarlo ya no otra vez', async () => {
  const nuevo = new Date(AHORA + 28 * MIN).toISOString();
  const r = await correr({
    toques: [12 * MIN],
    respuestas: [{ tipo: 'renovado', expiresAt: nuevo }],
  });
  assert.deepEqual(r.pedidas, [13 * MIN]);
  assert.deepEqual(r.avisos, ['renovado']);
  assert.equal(r.duro, 28 * MIN);
});

test('si toca con un minuto en el reloj, se renueva en ese momento', async () => {
  const r = await correr({ toques: [14 * MIN] });
  assert.equal(r.pedidas[0], 14 * MIN);
});

test('con el tope o un API anterior no se insiste; sin respuesta se reintenta cada 15 s', async () => {
  const toques = [13 * MIN];
  assert.equal((await correr({ toques, respuestas: [{ tipo: 'no-mas' }] })).pedidas.length, 1);
  const vencido = await correr({ toques, respuestas: [{ tipo: 'vencido' }] });
  assert.deepEqual([vencido.pedidas.length, vencido.avisos], [1, ['vencido']]);
  const caido = await correr({ toques });
  assert.deepEqual(caido.pedidas.slice(0, 3), [13 * MIN, 13 * MIN + 15_000, 13 * MIN + 30_000]);
});

test('con la pestaña oculta o cobrando no se pide renovar', async () => {
  assert.deepEqual((await correr({ toques: [13 * MIN], enPantalla: false })).pedidas, []);
});

test('lo que contesta renovar', () => {
  assert.deepEqual(leerRenovacion(200, { ttlSeconds: 900 }, AHORA), {
    tipo: 'renovado',
    expiresAt: '2026-12-25T18:15:00.000Z',
  });
  assert.equal(leerRenovacion(409, { code: 'HOLD_EXPIRED' }, AHORA).tipo, 'vencido');
  for (const [status, code] of [
    [404, undefined],
    [409, 'HOLD_RENEW_LIMIT'],
    [409, 'SEAT_PAYING'],
    [409, 'HOLD_NOT_YOURS'],
    [409, 'HOLD_CONVERTED'],
  ] as const) {
    assert.equal(leerRenovacion(status, { code }, AHORA).tipo, 'no-mas', `${status} ${code}`);
  }
  assert.equal(leerRenovacion(503, null, AHORA).tipo, 'sin-respuesta');
});
