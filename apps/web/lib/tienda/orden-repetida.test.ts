import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decidirOrdenRepetida } from './orden-repetida.ts';

const ESTADOS = [
  'PENDING',
  'COMPLETED',
  'FAILED',
  'REFUNDED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'PENDING_REFUND',
];

test('con el mismo total se sigue como siempre, sea cual sea el estado', () => {
  for (const status of ESTADOS) {
    assert.deepEqual(
      decidirOrdenRepetida({ status, totalAmount: '558.00' }, 558),
      { tipo: 'seguir' },
      status
    );
  }
});

test('sin total con qué comparar se sigue (no se inventa un conflicto)', () => {
  assert.deepEqual(decidirOrdenRepetida({ status: 'PENDING' }, 558), { tipo: 'seguir' });
  assert.deepEqual(decidirOrdenRepetida({ status: 'PENDING', totalAmount: '558' }, null), {
    tipo: 'seguir',
  });
  assert.deepEqual(decidirOrdenRepetida({ status: 'PENDING', totalAmount: 'abc' }, 558), {
    tipo: 'seguir',
  });
});

test('total distinto y la orden ya se pagó (o se reembolsó): se lleva a su compra, nunca «pagar otra vez»', () => {
  for (const status of ['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']) {
    assert.deepEqual(
      decidirOrdenRepetida({ status, totalAmount: '600.00' }, 558),
      { tipo: 'ir-a-su-compra', motivo: 'pagada' },
      status
    );
  }
});

test('total distinto y pendiente (con o sin cobro): ni se suelta la llave ni se invita a pagar', () => {
  assert.deepEqual(decidirOrdenRepetida({ status: 'PENDING', totalAmount: '600' }, 558), {
    tipo: 'sin-cobro',
  });
  assert.deepEqual(decidirOrdenRepetida({ status: 'PENDING', totalAmount: '600' }, 558), {
    tipo: 'sin-cobro',
  });
});

test('total distinto y estado desconocido o ausente: ante la duda, sin cobro (nunca reintentar)', () => {
  assert.deepEqual(decidirOrdenRepetida({ totalAmount: '600' }, 558), { tipo: 'sin-cobro' });
  assert.deepEqual(decidirOrdenRepetida({ status: 'ALGO_NUEVO', totalAmount: '600' }, 558), {
    tipo: 'sin-cobro',
  });
});

test('solo FAILED y CANCELLED permiten intentar de nuevo', () => {
  for (const status of ['FAILED', 'CANCELLED']) {
    assert.deepEqual(
      decidirOrdenRepetida({ status, totalAmount: '600.00' }, 558),
      { tipo: 'reintentar' },
      status
    );
  }
  for (const status of ESTADOS.filter((s) => s !== 'FAILED' && s !== 'CANCELLED')) {
    assert.notEqual(
      decidirOrdenRepetida({ status, totalAmount: '600.00' }, 558).tipo,
      'reintentar',
      status
    );
  }
});

test('la repetición mínima del API (sin pago, con replayed) se decide solo por estado y total', () => {
  const minima = {
    id: 'o1',
    publicId: 'BT-1',
    status: 'PENDING',
    totalAmount: '600.00',
    currency: 'MXN',
    expiresAt: '2026-12-21T20:00:00Z',
    replayed: true,
  };
  assert.deepEqual(decidirOrdenRepetida(minima, 558), { tipo: 'sin-cobro' });
  assert.deepEqual(decidirOrdenRepetida({ ...minima, status: 'COMPLETED' }, 558), {
    tipo: 'ir-a-su-compra',
    motivo: 'pagada',
  });
  assert.deepEqual(decidirOrdenRepetida({ ...minima, status: 'CANCELLED' }, 558), {
    tipo: 'reintentar',
  });
});
