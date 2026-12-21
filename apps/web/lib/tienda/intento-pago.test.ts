import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkoutFingerprint,
  clearCheckoutAttempt,
  getCheckoutIdempotencyKey,
} from '../checkout-attempt.ts';

// `sessionStorage` mínimo: la librería solo lo lee y lo escribe como texto.
function conSesion() {
  const datos = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
  };
}

const base = { eventId: 'e1', holdIds: ['h2', 'h1'], paymentMethod: 'CARD' };

test('«Pagar» y «Reintentar» del mismo intento mandan la misma llave', () => {
  conSesion();
  const huella = checkoutFingerprint(base);
  const pagar = getCheckoutIdempotencyKey(huella);
  const reintentar = getCheckoutIdempotencyKey(
    checkoutFingerprint({ ...base, holdIds: ['h1', 'h2'] })
  );
  assert.equal(reintentar, pagar);
});

test('otro método, otro cupón o otro plan de meses es otro intento y otra llave', () => {
  conSesion();
  const a = getCheckoutIdempotencyKey(checkoutFingerprint(base));
  const spei = getCheckoutIdempotencyKey(checkoutFingerprint({ ...base, paymentMethod: 'SPEI' }));
  assert.notEqual(spei, a);
  const cupon = getCheckoutIdempotencyKey(checkoutFingerprint({ ...base, promotionCode: 'ab12' }));
  assert.notEqual(cupon, spei);
  const meses = getCheckoutIdempotencyKey(checkoutFingerprint({ ...base, installments: 6 }));
  assert.notEqual(meses, cupon);
});

test('el plan de 1 mes (contado) no cambia la huella', () => {
  assert.equal(checkoutFingerprint({ ...base, installments: 1 }), checkoutFingerprint({ ...base }));
});

test('al confirmarse la orden el intento termina y la siguiente compra nace con otra llave', () => {
  conSesion();
  const huella = checkoutFingerprint(base);
  const antes = getCheckoutIdempotencyKey(huella);
  assert.equal(getCheckoutIdempotencyKey(huella), antes);
  clearCheckoutAttempt();
  assert.notEqual(getCheckoutIdempotencyKey(huella), antes);
});
