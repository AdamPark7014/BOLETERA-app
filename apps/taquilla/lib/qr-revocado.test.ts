import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { firmadoConClaveRevocada } from './qr-revocado.ts';

const vieja = '11'.repeat(32);
const nueva = '22'.repeat(32);
const ahora = 1_800_000_000_000;

// Como firma el servidor (y el teléfono del comprador).
const firma = (clave: string, ms: number) =>
  'v2.' +
  createHmac('sha256', Buffer.from(clave, 'hex'))
    .update(`v2:tk1:ev1:${Math.floor(ms / 15000)}`)
    .digest('hex')
    .slice(0, 32);

test('el QR de quien dio el boleto se reconoce, también en captura de hace media hora', async () => {
  for (const ms of [ahora, ahora - 30 * 60_000, ahora + 60_000]) {
    assert.equal(
      await firmadoConClaveRevocada('tk1', 'ev1', firma(vieja, ms), [vieja], ahora),
      true
    );
  }
});

test('el QR del dueño nuevo no se confunde con uno viejo', async () => {
  assert.equal(
    await firmadoConClaveRevocada('tk1', 'ev1', firma(nueva, ahora), [vieja], ahora),
    false
  );
});

test('sin claves revocadas o sin firma no se rechaza nada', async () => {
  assert.equal(await firmadoConClaveRevocada('tk1', 'ev1', firma(vieja, ahora), [], ahora), false);
  assert.equal(
    await firmadoConClaveRevocada('tk1', 'ev1', firma(vieja, ahora), undefined, ahora),
    false
  );
  assert.equal(await firmadoConClaveRevocada('tk1', 'ev1', undefined, [vieja], ahora), false);
});
