import { strict as assert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { decidirSinRed, type PasadaLocal } from './puerta-sin-red.ts';

const KEY_OLD = 'ab'.repeat(32);
const NOW = Date.parse('2026-12-25T18:00:00Z');
const firma = (key: string, ms = NOW) =>
  'v2.' +
  createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`v2:t1:e1:${Math.floor(ms / 15_000)}`)
    .digest('hex')
    .slice(0, 32);

const decide = async (
  over: {
    signature?: string;
    entry?: { st: 'S' | 'U'; rk?: string[] } | null;
    previa?: PasadaLocal;
    modo?: 'ENTRY' | 'EXIT';
  } = {}
) =>
  (
    await decidirSinRed({
      qr: { ticketId: 't1', eventId: 'e1', signature: over.signature },
      entry: over.entry === null ? undefined : (over.entry ?? { st: 'S' }),
      previa: over.previa,
      modo: over.modo ?? 'ENTRY',
      ahoraMs: NOW,
    })
  ).tipo;

const pasada = (outcome: PasadaLocal['outcome']): PasadaLocal => ({
  outcome,
  scannedAt: new Date(NOW - 60_000).toISOString(),
});
const regalado = { st: 'S' as const, rk: [KEY_OLD] };

test('un boleto que nunca cambió de dueño pasa sin red como siempre', async () => {
  assert.equal(await decide(), 'adelante');
});

test('uno que cambió de dueño no pasa solo: el personal decide', async () => {
  assert.equal(
    await decide({ entry: regalado, signature: `v2.${'0'.repeat(32)}` }),
    'sin-comprobar'
  );
});

test('el QR de quien lo regaló, o sin firma, se rechaza', async () => {
  assert.equal(await decide({ entry: regalado, signature: firma(KEY_OLD) }), 'dueno-anterior');
  assert.equal(await decide({ entry: regalado }), 'dueno-anterior');
});

test('ya dejado pasar a mano: se avisa y no se ofrece otra vez', async () => {
  assert.equal(
    await decide({
      entry: regalado,
      signature: `v2.${'0'.repeat(32)}`,
      previa: pasada('manual'),
    }),
    'ya-a-mano'
  );
});

test('repetido en esta puerta sin poder comprobar: avisa y decide el personal', async () => {
  assert.equal(await decide({ previa: pasada('ok') }), 'ya-entro-sin-comprobar');
});

test('si la primera pasada en esta puerta sí se comprobó, el repetido es «ya entró»', async () => {
  const comprobada = { ...pasada('ok'), comprobado: true };
  assert.equal(await decide({ previa: comprobada }), 'ya-entro');
  assert.equal(
    await decide({ entry: regalado, signature: `v2.${'0'.repeat(32)}`, previa: comprobada }),
    'ya-entro'
  );
});

test('una salida ya no cuenta como «está dentro» al volver a entrar', async () => {
  assert.equal(await decide({ previa: pasada('unknown') }), 'adelante');
});

test('la lista ya lo traía usado: ya entró', async () => {
  assert.equal(await decide({ entry: { st: 'U' } }), 'ya-entro');
  assert.equal(await decide({ previa: pasada('duplicate') }), 'ya-entro');
});

test('si la lista nueva ya lo trae usado, manda sobre una pasada local sin comprobar', async () => {
  for (const previa of [pasada('ok'), pasada('manual')]) {
    assert.equal(await decide({ entry: { st: 'U' }, previa }), 'ya-entro');
  }
});

test('un QR que no estaba en la lista no se vuelve «ya entró» al repetirlo', async () => {
  assert.equal(await decide({ entry: null, previa: pasada('unknown') }), 'no-en-lista');
});

test('la salida no se confunde con un repetido', async () => {
  assert.equal(await decide({ previa: pasada('ok'), modo: 'EXIT' }), 'salida');
  assert.equal(await decide({ modo: 'EXIT' }), 'no-esta-dentro');
  assert.equal(await decide({ entry: { st: 'U' }, modo: 'EXIT' }), 'salida');
});
