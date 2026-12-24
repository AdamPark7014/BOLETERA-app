import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  conTerminalCobrada,
  conTotalConfirmado,
  conflictoDeRespuesta,
  desenlaceDeError,
  firmaDeVenta,
  intentoParaCobrar,
  siguienteIntento,
  type DatosDeFirma,
  type IntentoDeVenta,
} from './sale-attempt.ts';
import type { IntentoCobro } from './sale-conflict.ts';

const base: DatosDeFirma = {
  eventId: 'ev-1',
  offerId: 'of-1',
  quantity: 2,
  method: 'CARD',
  expectedTotal: 500,
};

function claves() {
  let n = 0;
  return () => `clave-${(n += 1)}`;
}

test('la firma no depende del orden de asientos ni de tipos de comprador', () => {
  const a = firmaDeVenta({
    ...base,
    seatIds: ['b2', 'a1'],
    buyerTypes: [
      { buyerTypeId: 'nino', quantity: 1 },
      { buyerTypeId: 'inapam', quantity: 1 },
    ],
  });
  const b = firmaDeVenta({
    ...base,
    seatIds: ['a1', 'b2'],
    buyerTypes: [
      { buyerTypeId: 'inapam', quantity: 1 },
      { buyerTypeId: 'nino', quantity: 1 },
    ],
  });
  assert.equal(a, b);
});

test('con asientos la cantidad suelta no cuenta; sin asientos sí', () => {
  assert.equal(
    firmaDeVenta({ ...base, seatIds: ['a1'], quantity: 1 }),
    firmaDeVenta({ ...base, seatIds: ['a1'], quantity: 7 })
  );
  assert.notEqual(firmaDeVenta({ ...base, quantity: 1 }), firmaDeVenta({ ...base, quantity: 2 }));
});

test('cambia la venta cuando cambia cualquiera de sus datos', () => {
  const f = firmaDeVenta(base);
  assert.notEqual(f, firmaDeVenta({ ...base, eventId: 'ev-2' }));
  assert.notEqual(f, firmaDeVenta({ ...base, offerId: 'of-2' }));
  assert.notEqual(f, firmaDeVenta({ ...base, method: 'CASH' }));
  assert.notEqual(f, firmaDeVenta({ ...base, expectedTotal: 575 }));
  assert.notEqual(f, firmaDeVenta({ ...base, discountCode: 'PROMO' }));
  assert.notEqual(f, firmaDeVenta({ ...base, seatIds: ['a1', 'a2'] }));
  assert.notEqual(f, firmaDeVenta({ ...base, buyerTypes: [{ buyerTypeId: 'nino', quantity: 1 }] }));
  const mixto = firmaDeVenta({ ...base, method: 'MIXED', cashPart: 100, cardPart: 400 });
  assert.notEqual(mixto, firmaDeVenta({ ...base, method: 'MIXED', cashPart: 150, cardPart: 350 }));
});

test('un tipo de comprador en cero y los centavos de más no cambian la venta', () => {
  assert.equal(
    firmaDeVenta({ ...base, buyerTypes: [{ buyerTypeId: 'nino', quantity: 0 }] }),
    firmaDeVenta(base)
  );
  assert.equal(
    firmaDeVenta({ ...base, expectedTotal: 500.0000001 }),
    firmaDeVenta({ ...base, expectedTotal: 500 })
  );
  assert.equal(
    firmaDeVenta({ ...base, discountCode: ' PROMO ' }),
    firmaDeVenta({ ...base, discountCode: 'PROMO' })
  );
});

test('el mismo toque repetido de la misma venta reusa la clave; otra venta arma una nueva', () => {
  const nueva = claves();
  const f = firmaDeVenta(base);
  const uno = intentoParaCobrar(null, f, nueva);
  assert.equal(uno.clientSaleId, 'clave-1');
  assert.equal(uno.terminalCobrada, false);
  assert.equal(uno.confirmado, null);

  // Mismo cobro tras un fallo incierto: misma clave, aunque ya se haya pedido la terminal.
  const cobrada = conTerminalCobrada(uno);
  const dos = intentoParaCobrar(cobrada, f, nueva);
  assert.equal(dos.clientSaleId, 'clave-1');
  assert.equal(dos.terminalCobrada, true);

  // El cajero cambió la venta: otra clave y la terminal se vuelve a pedir.
  const otra = intentoParaCobrar(cobrada, firmaDeVenta({ ...base, quantity: 3 }), nueva);
  assert.equal(otra.clientSaleId, 'clave-2');
  assert.equal(otra.terminalCobrada, false);
});

const confirmado: IntentoCobro = {
  clientSaleId: 'vieja',
  sale: { tender: 'CARD', expectedTotal: 575, cardAmount: 575 },
  cash: null,
};

function conTerminalYTotal(): IntentoDeVenta {
  const i = intentoParaCobrar(null, firmaDeVenta(base), claves());
  return conTotalConfirmado(conTerminalCobrada(i), confirmado);
}

test('el cobro confirmado lleva la clave del intento', () => {
  const i = conTerminalYTotal();
  assert.equal(i.confirmado?.clientSaleId, i.clientSaleId);
  assert.equal(i.confirmado?.sale.expectedTotal, 575);
});

test('se descarta cuando la venta terminó: vendida, por devolver o guardada sin red', () => {
  const i = conTerminalYTotal();
  for (const d of ['VENDIDA', 'POR_DEVOLVER', 'GUARDADA_SIN_RED'] as const) {
    assert.equal(siguienteIntento(i, d, claves()), null, d);
  }
});

test('total cambiado, en proceso o incierto: es el mismo intento, misma clave, misma terminal', () => {
  const i = conTerminalYTotal();
  for (const d of ['TOTAL_CAMBIO', 'EN_PROCESO', 'INCIERTO'] as const) {
    const s = siguienteIntento(i, d, claves());
    assert.equal(s, i, d);
  }
});

test('fallida o rechazo definitivo con la terminal cobrada: clave nueva y el total CONFIRMADO se conserva', () => {
  const i = conTerminalYTotal();
  for (const d of ['FALLIDA', 'RECHAZO_DEFINITIVO'] as const) {
    const s = siguienteIntento(i, d, () => 'clave-nueva');
    assert.ok(s, d);
    assert.equal(s.clientSaleId, 'clave-nueva');
    assert.equal(s.terminalCobrada, true);
    assert.equal(s.confirmado?.clientSaleId, 'clave-nueva');
    // El total que ya se cobró (575) sigue siendo el que se manda, no el de la pantalla (500).
    assert.equal(s.confirmado?.sale.expectedTotal, 575);
    assert.equal(s.firma, i.firma);
  }
});

test('fallida o rechazo sin terminal cobrada (efectivo): se descarta y la siguiente venta arma clave nueva', () => {
  const efectivo = conTotalConfirmado(intentoParaCobrar(null, firmaDeVenta(base), claves()), {
    clientSaleId: 'x',
    sale: { tender: 'CASH', expectedTotal: 575, cashReceived: 600 },
    cash: { received: 600, change: 25 },
  });
  assert.equal(siguienteIntento(efectivo, 'FALLIDA', claves()), null);
  assert.equal(siguienteIntento(efectivo, 'RECHAZO_DEFINITIVO', claves()), null);
});

test('qué errores son un «no» definitivo y cuáles no se sabe', () => {
  for (const s of [400, 403, 404, 409, 410, 422]) {
    assert.equal(desenlaceDeError(s), 'RECHAZO_DEFINITIVO', String(s));
  }
  for (const s of [401, 408, 429, 500, 502, 503, 504]) {
    assert.equal(desenlaceDeError(s), 'INCIERTO', String(s));
  }
  assert.equal(desenlaceDeError(undefined), 'INCIERTO');
  assert.equal(desenlaceDeError(null), 'INCIERTO');
});

test('un 200 solo es venta hecha con la orden COMPLETED', () => {
  assert.equal(conflictoDeRespuesta({ status: 'COMPLETED', publicId: 'BT-1' }), null);
  assert.equal(conflictoDeRespuesta({ status: 'completed' }), null);
  assert.equal(conflictoDeRespuesta({ status: 'PAID' }), null);
  // API anterior sin estado: se da por completada.
  assert.equal(conflictoDeRespuesta({}), null);
  assert.equal(conflictoDeRespuesta({ status: '' }), null);
});

test('un 200 con la orden PENDING es «en proceso» con su folio', () => {
  assert.deepEqual(conflictoDeRespuesta({ status: 'PENDING', publicId: 'BT-7' }), {
    kind: 'ORDER_PENDING',
    publicId: 'BT-7',
    message: null,
  });
});

test('un 200 con la orden cancelada, fallida o devuelta no es venta: se trata como fallida', () => {
  for (const status of ['CANCELLED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'ALGO_NUEVO']) {
    const c = conflictoDeRespuesta({ status, publicId: 'BT-8' });
    assert.equal(c?.kind, 'ORDER_FAILED', status);
  }
});

test('un 200 con la orden PENDING_REFUND es «por devolver» con el total cobrado', () => {
  const c = conflictoDeRespuesta({
    status: 'PENDING_REFUND',
    publicId: 'BT-9',
    total: '450',
    paymentMethod: 'card',
  });
  assert.deepEqual(c, {
    kind: 'REFUND_REQUIRED',
    publicId: 'BT-9',
    refundAmount: 450,
    currency: 'MXN',
    paymentMethod: 'CARD',
    reason: null,
    message: null,
  });
  // Sin total válido no se puede decir cuánto devolver: cae a venta fallida.
  assert.equal(conflictoDeRespuesta({ status: 'PENDING_REFUND', total: 0 })?.kind, 'ORDER_FAILED');
});
