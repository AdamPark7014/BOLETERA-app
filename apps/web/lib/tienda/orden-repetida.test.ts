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
      decidirOrdenRepetida({ status, totalAmount: '558.00', payment: null }, 558),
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
      decidirOrdenRepetida({ status, totalAmount: '600.00', payment: null }, 558),
      { tipo: 'ir-a-su-compra', motivo: 'pagada' },
      status
    );
  }
});

test('total distinto y pendiente con un cobro en marcha: se lleva a su compra', () => {
  assert.deepEqual(
    decidirOrdenRepetida(
      { status: 'PENDING', totalAmount: '600', payment: { status: 'PENDING' } },
      558
    ),
    { tipo: 'ir-a-su-compra', motivo: 'pago-en-curso' }
  );
});

test('total distinto y pendiente SIN cobro iniciado: ni se suelta la llave ni se invita a pagar', () => {
  assert.deepEqual(
    decidirOrdenRepetida({ status: 'PENDING', totalAmount: '600', payment: null }, 558),
    {
      tipo: 'sin-cobro',
    }
  );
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
      decidirOrdenRepetida({ status, totalAmount: '600.00', payment: null }, 558),
      { tipo: 'reintentar' },
      status
    );
  }
  for (const status of ESTADOS.filter((s) => s !== 'FAILED' && s !== 'CANCELLED')) {
    assert.notEqual(
      decidirOrdenRepetida({ status, totalAmount: '600.00', payment: null }, 558).tipo,
      'reintentar',
      status
    );
  }
});

test('un pago en marcha manda sobre un estado fallido solo si la orden sigue PENDING', () => {
  assert.deepEqual(
    decidirOrdenRepetida(
      { status: 'FAILED', totalAmount: '600', payment: { status: 'FAILED' } },
      558
    ),
    { tipo: 'reintentar' }
  );
});
