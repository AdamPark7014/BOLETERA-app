import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkoutFingerprint,
  clearCheckoutAttempt,
  getCheckoutIdempotencyKey,
  ordenMuerta,
  registrarOrdenDeIntento,
  soltarIntentoDeOrden,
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
  return datos;
}

const TARJETA = () => checkoutFingerprint(base);
const SPEI = () => checkoutFingerprint({ ...base, paymentMethod: 'SPEI' });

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

test('tarjeta → SPEI → tarjeta: el primer cobro con tarjeta conserva SU llave', () => {
  conSesion();
  const tarjeta = getCheckoutIdempotencyKey(TARJETA());
  const spei = getCheckoutIdempotencyKey(SPEI());
  assert.notEqual(spei, tarjeta);
  // Vuelve a tarjeta: si la primera respuesta se perdió, el API reconoce la llave y devuelve esa orden.
  assert.equal(getCheckoutIdempotencyKey(TARJETA()), tarjeta);
  // Y SPEI sigue con la suya.
  assert.equal(getCheckoutIdempotencyKey(SPEI()), spei);
});

test('con la orden ya creada la llave se queda: «Pagar» otra vez devuelve la misma orden', () => {
  conSesion();
  const llave = getCheckoutIdempotencyKey(TARJETA());
  registrarOrdenDeIntento(TARJETA(), 'BT-1');
  assert.equal(getCheckoutIdempotencyKey(TARJETA()), llave);
});

test('una orden que el banco dio por fallida suelta solo su llave', () => {
  conSesion();
  const tarjeta = getCheckoutIdempotencyKey(TARJETA());
  const spei = getCheckoutIdempotencyKey(SPEI());
  registrarOrdenDeIntento(TARJETA(), 'BT-1');
  registrarOrdenDeIntento(SPEI(), 'BT-2');
  soltarIntentoDeOrden('BT-1');
  assert.notEqual(getCheckoutIdempotencyKey(TARJETA()), tarjeta);
  assert.equal(getCheckoutIdempotencyKey(SPEI()), spei);
});

test('soltar una orden desconocida o vacía no toca nada', () => {
  conSesion();
  const tarjeta = getCheckoutIdempotencyKey(TARJETA());
  soltarIntentoDeOrden('BT-NO-EXISTE');
  soltarIntentoDeOrden('');
  assert.equal(getCheckoutIdempotencyKey(TARJETA()), tarjeta);
});

test('sin lugares apartados (vencieron o se soltaron) no queda ninguna llave', () => {
  const datos = conSesion();
  const tarjeta = getCheckoutIdempotencyKey(TARJETA());
  getCheckoutIdempotencyKey(SPEI());
  clearCheckoutAttempt();
  assert.equal(datos.size, 0);
  assert.notEqual(getCheckoutIdempotencyKey(TARJETA()), tarjeta);
});

test('el formato anterior de una sola llave se descarta al guardar', () => {
  const datos = conSesion();
  datos.set('boletera_checkout_attempt', JSON.stringify({ fingerprint: 'x', key: 'vieja' }));
  getCheckoutIdempotencyKey(TARJETA());
  assert.equal(datos.has('boletera_checkout_attempt'), false);
});

test('el tope de huellas suelta las más viejas y conserva la nueva', () => {
  const datos = conSesion();
  const primera = getCheckoutIdempotencyKey(checkoutFingerprint({ ...base, promotionCode: 'P0' }));
  for (let i = 1; i <= 14; i++) {
    getCheckoutIdempotencyKey(checkoutFingerprint({ ...base, promotionCode: `P${i}` }));
  }
  const guardadas = JSON.parse(datos.get('boletera_checkout_attempts') ?? '[]') as {
    key: string;
  }[];
  assert.equal(guardadas.length, 12);
  assert.equal(
    guardadas.some((g) => g.key === primera),
    false
  );
});

test('una huella de hace más de 6 horas ya no sirve', () => {
  const datos = conSesion();
  const huella = TARJETA();
  datos.set(
    'boletera_checkout_attempts',
    JSON.stringify([{ fingerprint: huella, key: 'vieja', at: Date.now() - 7 * 3600 * 1000 }])
  );
  assert.notEqual(getCheckoutIdempotencyKey(huella), 'vieja');
});

test('solo FAILED y CANCELLED son una orden muerta', () => {
  assert.equal(ordenMuerta('FAILED'), true);
  assert.equal(ordenMuerta('CANCELLED'), true);
  for (const vivo of ['PENDING', 'COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']) {
    assert.equal(ordenMuerta(vivo), false, vivo);
  }
  assert.equal(ordenMuerta(undefined), false);
  assert.equal(ordenMuerta(null), false);
});
