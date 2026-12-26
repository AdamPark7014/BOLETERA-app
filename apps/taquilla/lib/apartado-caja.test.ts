import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  avisoDeApartado,
  leerApartado,
  motivoParaNoCobrar,
  reloj,
  tocaRenovar,
  venceAqui,
} from './apartado-caja.ts';

const AHORA = 1_800_000_000_000;
const min = (n: number) => AHORA + n * 60_000;

test('200: el vencimiento se cuenta con el ttl del servidor, en el reloj de este equipo', () => {
  const r = leerApartado(
    200,
    {
      holdIds: ['a'],
      expiresAt: new Date(min(99)).toISOString(),
      ttlSeconds: 600,
      renewableUntil: new Date(min(99) + 600_000).toISOString(),
    },
    AHORA
  );
  assert.deepEqual(r, { tipo: 'VIVO', vence: min(10), tope: min(20), pagando: false });
});

test('409: cada código dice qué pasó; el tope trae su vencimiento', () => {
  const de = (code: string, extra: Record<string, unknown> = {}) =>
    leerApartado(409, { code, ...extra }, AHORA).tipo;
  assert.equal(de('HOLD_EXPIRED'), 'VENCIDO');
  assert.equal(de('HOLD_NOT_YOURS'), 'AJENO');
  assert.equal(de('SEAT_PAYING'), 'PAGANDO');
  assert.equal(de('HOLD_CONVERTED'), 'VENDIDO');
  assert.deepEqual(
    leerApartado(
      409,
      { code: 'HOLD_RENEW_LIMIT', expiresAt: new Date(min(3)).toISOString() },
      AHORA
    ),
    { tipo: 'TOPE', vence: min(3) }
  );
});

test('404 sin código es un API anterior y sin red no hay respuesta: nada se suelta', () => {
  assert.equal(leerApartado(404, {}, AHORA).tipo, 'SIN_API');
  assert.match(motivoParaNoCobrar({ tipo: 'SIN_API' }) ?? '', /versión del servidor no lo soporta/);
  // Con código contesta el servidor de hoy: se enseña su texto, no «servidor viejo».
  const hoy = leerApartado(
    404,
    { code: 'HOLD_NOT_FOUND', message: 'Ese apartado no existe.' },
    AHORA
  );
  assert.deepEqual(hoy, { tipo: 'SIN_RESPUESTA', mensaje: 'Ese apartado no existe.' });
  assert.equal(motivoParaNoCobrar(hoy), 'Ese apartado no existe. No se cobró.');
  assert.equal(leerApartado(0, null, AHORA).tipo, 'SIN_RESPUESTA');
  assert.equal(leerApartado(500, { message: 'x' }, AHORA).tipo, 'SIN_RESPUESTA');
  assert.equal(leerApartado(409, {}, AHORA).tipo, 'SIN_RESPUESTA');
});

test('el aviso sale solo cuando falta poco, y dice si todavía se puede alargar', () => {
  const base = { ahora: AHORA, sinRenovar: false };
  assert.equal(avisoDeApartado({ ...base, vence: min(5), tope: null }), null);
  assert.deepEqual(avisoDeApartado({ ...base, vence: min(1.5), tope: null }), {
    texto: 'Los lugares apartados vencen en 1:30.',
    renovable: true,
  });
  assert.deepEqual(avisoDeApartado({ ...base, vence: min(1.5), tope: min(4) }), {
    texto: 'Los lugares apartados vencen en 1:30. Tiempo máximo: 4:00.',
    renovable: true,
  });
  assert.deepEqual(avisoDeApartado({ ...base, vence: min(1.5), tope: min(1.5) }), {
    texto: 'Ya no se puede alargar: cobra antes de 1:30 o los lugares se liberan.',
    renovable: false,
  });
  assert.deepEqual(avisoDeApartado({ ahora: AHORA, vence: min(1), tope: null, sinRenovar: true }), {
    texto: 'Los lugares apartados vencen en 1:00.',
    renovable: false,
  });
  assert.equal(avisoDeApartado({ ...base, vence: AHORA, tope: null }), null);
  assert.equal(reloj(65_000), '1:05');
});

test('se alarga solo con 2 minutos o menos y la cajera en la venta hace menos de 3', () => {
  const base = { ahora: AHORA, quedaMs: 90_000, ultimaActividad: AHORA - 10_000, ultimoIntento: 0 };
  assert.equal(tocaRenovar(base), true);
  assert.equal(tocaRenovar({ ...base, quedaMs: 121_000 }), false);
  assert.equal(tocaRenovar({ ...base, quedaMs: 0 }), false);
  assert.equal(tocaRenovar({ ...base, ultimaActividad: AHORA - 181_000 }), false);
  assert.equal(tocaRenovar({ ...base, ultimoIntento: AHORA - 5_000 }), false);
});

test('apartado recién hecho: el reloj sale del tiempo del servidor, no de la hora de la PC', () => {
  // La PC va 10 minutos adelantada: contra `expiresAt` el apartado ya estaría vencido.
  const enLaPc = AHORA + 600_000;
  const r = { expiresAt: new Date(min(5)).toISOString(), ttlSeconds: 300 };
  assert.equal(venceAqui(r, enLaPc), enLaPc + 300_000);
  // API anterior, sin `ttlSeconds`: queda la hora que mandó.
  assert.equal(venceAqui({ expiresAt: r.expiresAt, ttlSeconds: 0 }, enLaPc), min(5));
});

test('antes de la terminal: solo se cobra con el apartado confirmado por el servidor', () => {
  assert.equal(
    motivoParaNoCobrar({ tipo: 'VIVO', vence: min(5), tope: null, pagando: false }),
    null
  );
  for (const estado of [
    { tipo: 'VENCIDO' },
    { tipo: 'AJENO' },
    { tipo: 'VENDIDO' },
    { tipo: 'PAGANDO' },
    { tipo: 'SIN_API' },
    { tipo: 'SIN_RESPUESTA' },
    { tipo: 'TOPE', vence: min(1) },
    { tipo: 'VIVO', vence: min(5), tope: null, pagando: true },
  ] as const) {
    assert.match(motivoParaNoCobrar(estado) ?? '', /No se cobró/, estado.tipo);
  }
});
