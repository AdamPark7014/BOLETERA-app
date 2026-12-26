import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  arrancarCobro,
  cobroGuardado,
  conEnviado,
  leerIntentoGuardado,
  conTerminalCobrada,
  intentoComprometido,
  respuestaDevuelta,
  sinTerminalCobrada,
  conTotalConfirmado,
  conflictoDeRespuesta,
  desenlaceDeError,
  firmaDeVenta,
  intentoParaCobrar,
  siguienteIntento,
  type DatosDeFirma,
  type IntentoDeVenta,
  desenlaceDeRevision,
  montosPorDevolver,
} from './sale-attempt.ts';
import type { IntentoCobro } from './sale-conflict.ts';

const base: DatosDeFirma = {
  eventId: 'ev-1',
  offerId: 'of-1',
  quantity: 2,
  method: 'CARD',
};

function empieza(firma: string, nueva: () => string): IntentoDeVenta {
  const r = arrancarCobro(null, firma, nueva);
  if (r.kind !== 'COBRAR') throw new Error('debía cobrar');
  return r.intento;
}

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
  assert.notEqual(f, firmaDeVenta({ ...base, discountCode: 'PROMO' }));
  assert.notEqual(f, firmaDeVenta({ ...base, seatIds: ['a1', 'a2'] }));
  assert.notEqual(f, firmaDeVenta({ ...base, buyerTypes: [{ buyerTypeId: 'nino', quantity: 1 }] }));
});

test('la clave distingue efectivo, tarjeta y mixto', () => {
  const firmas = (['CASH', 'CARD', 'MIXED'] as const).map((method) =>
    firmaDeVenta({ ...base, method })
  );
  assert.equal(new Set(firmas).size, 3);
});

test('el total y el reparto del mixto no cambian la venta (la cotización llega sola)', () => {
  const conTotal = (t: number, c: number) =>
    firmaDeVenta({ ...base, method: 'MIXED', expectedTotal: t, cashPart: c } as DatosDeFirma);
  assert.equal(conTotal(500, 100), conTotal(575, 150));
});

test('un tipo de comprador en cero y los centavos de más no cambian la venta', () => {
  assert.equal(
    firmaDeVenta({ ...base, buyerTypes: [{ buyerTypeId: 'nino', quantity: 0 }] }),
    firmaDeVenta(base)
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
  const cobrada = conTerminalCobrada(uno, 500);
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
  return conTotalConfirmado(conTerminalCobrada(i, 500), confirmado);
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

test('total cambiado, en proceso o incierto: misma clave, misma terminal', () => {
  const i = conTerminalYTotal();
  for (const d of ['TOTAL_CAMBIO', 'EN_PROCESO', 'INCIERTO'] as const) {
    const s = siguienteIntento(i, d, claves());
    assert.ok(s, d);
    assert.equal(s.clientSaleId, i.clientSaleId, d);
    assert.equal(s.terminalCobrada, true, d);
    assert.equal(s.confirmado, i.confirmado, d);
    assert.equal(s.sinRespuesta, d !== 'TOTAL_CAMBIO', d);
  }
});

test('tras un envío sin respuesta, cambiar la venta queda bloqueado (no se arma otra clave)', () => {
  const nueva = claves();
  const f = firmaDeVenta({ ...base, method: 'CASH' });
  const i = siguienteIntento(empieza(f, nueva), 'INCIERTO', nueva)!;
  const otra = arrancarCobro(i, firmaDeVenta({ ...base, method: 'CASH', quantity: 1 }), nueva);
  assert.equal(otra.kind, 'BLOQUEADA');
  const misma = arrancarCobro(i, f, nueva);
  assert.equal(misma.kind, 'COBRAR');
  assert.equal(misma.kind === 'COBRAR' && misma.intento.clientSaleId, i.clientSaleId);
  // En proceso también bloquea; el servidor contestó «el total cambió» (no creó nada): ya no.
  assert.equal(
    arrancarCobro(siguienteIntento(i, 'EN_PROCESO', nueva), 'otra', nueva).kind,
    'BLOQUEADA'
  );
  assert.equal(
    arrancarCobro(siguienteIntento(i, 'TOTAL_CAMBIO', nueva), 'otra', nueva).kind,
    'COBRAR'
  );
});

test('la venta cambia con la tarjeta ya cobrada y rechazada: nueva clave y lo cobrado va a devolver', () => {
  const nueva = claves();
  const f = firmaDeVenta(base);
  const cobrada = conTerminalCobrada(empieza(f, nueva), 480);
  const rechazada = siguienteIntento(cobrada, 'RECHAZO_DEFINITIVO', nueva)!;
  assert.equal(intentoComprometido(rechazada), true);
  const otra = arrancarCobro(rechazada, firmaDeVenta({ ...base, seatIds: ['c3'] }), nueva);
  assert.equal(otra.kind, 'COBRAR');
  if (otra.kind !== 'COBRAR') return;
  assert.equal(otra.devolver, 480);
  assert.equal(otra.claveAnterior, rechazada.clientSaleId);
  assert.equal(otra.intento.terminalCobrada, false);
  assert.notEqual(otra.intento.clientSaleId, rechazada.clientSaleId);
  // Sin terminal cobrada no hay nada que devolver.
  const limpia = arrancarCobro(empieza(f, nueva), 'otra', nueva);
  assert.equal(limpia.kind === 'COBRAR' && limpia.devolver, 0);
});

test('una orden ya devuelta suelta la terminal cobrada', () => {
  assert.equal(respuestaDevuelta({ status: 'REFUNDED' }), true);
  assert.equal(respuestaDevuelta({ status: 'CANCELLED' }), false);
  assert.equal(respuestaDevuelta({ status: 'PARTIALLY_REFUNDED' }), false);
  const i = sinTerminalCobrada(conTerminalYTotal());
  assert.equal(i.terminalCobrada, false);
  assert.equal(i.montoTerminal, 0);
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

test('con la terminal cobrada o sin respuesta, el reintento manda lo ya enviado y no la pantalla', () => {
  const nueva = claves();
  const mixto: IntentoCobro = {
    clientSaleId: 'x',
    sale: { tender: 'MIXED', expectedTotal: 1000, cardAmount: 600, cashReceived: 400 },
    paymentParts: [
      { method: 'CASH', amount: 400 },
      { method: 'CARD', amount: 600 },
    ],
    cash: { received: 400, change: 0 },
  } as IntentoCobro;
  const i = conEnviado(empieza(firmaDeVenta({ ...base, method: 'MIXED' }), nueva), mixto);
  // Mandado y sin respuesta todavía: ya está comprometido desde antes de enviar.
  assert.equal(i.sinRespuesta, true);
  assert.equal(cobroGuardado(i)?.sale.cardAmount, 600);
  assert.equal(leerIntentoGuardado(JSON.stringify(i))?.clientSaleId, i.clientSaleId);
  assert.equal(
    cobroGuardado(empieza('otra', nueva)),
    null,
    'sin nada comprometido se arma de la pantalla'
  );
  const cobrada = conTerminalCobrada(i, 600);
  assert.equal(cobroGuardado(cobrada)?.sale.cardAmount, 600);
  assert.equal(cobroGuardado(cobrada)?.clientSaleId, i.clientSaleId);
  const incierta = siguienteIntento(i, 'INCIERTO', nueva)!;
  assert.equal(cobroGuardado(incierta)?.sale.expectedTotal, 1000);
  // Rechazo con la terminal cobrada: clave nueva, mismos montos.
  const rechazada = siguienteIntento(cobrada, 'RECHAZO_DEFINITIVO', () => 'k2')!;
  assert.equal(cobroGuardado(rechazada)?.clientSaleId, 'k2');
  assert.equal(cobroGuardado(rechazada)?.sale.cardAmount, 600);
});

test('el intento comprometido sobrevive a recargar; uno limpio o roto no', () => {
  const nueva = claves();
  const i = siguienteIntento(empieza(firmaDeVenta(base), nueva), 'INCIERTO', nueva)!;
  const leido = leerIntentoGuardado(JSON.stringify(i));
  assert.deepEqual(leido, i);
  assert.equal(leerIntentoGuardado(JSON.stringify(empieza(firmaDeVenta(base), nueva))), null);
  assert.equal(leerIntentoGuardado('{roto'), null);
  assert.equal(leerIntentoGuardado(null), null);
});

test('revisión con supervisor: libera solo sin venta vigente y lo cobrado pasa a devolver', () => {
  const nueva = claves();
  const mixto = {
    clientSaleId: 'x',
    sale: { tender: 'MIXED', expectedTotal: 1000, cardAmount: 600, cashReceived: 400 },
    paymentParts: [
      { method: 'CASH', amount: 400 },
      { method: 'CARD', amount: 600 },
    ],
    cash: { received: 400, change: 0 },
  } as IntentoCobro;
  const enviado = conEnviado(
    conTerminalCobrada(empieza(firmaDeVenta({ ...base, method: 'MIXED' }), nueva), 600),
    mixto
  );
  assert.deepEqual(montosPorDevolver(enviado), { cash: 400, card: 600 });
  assert.deepEqual(desenlaceDeRevision(enviado, { decision: 'RELEASE', publicId: null }), {
    kind: 'LIBERADA',
    devolver: { cash: 400, card: 600 },
  });
  assert.deepEqual(desenlaceDeRevision(enviado, { decision: 'SOLD', publicId: 'ORD-1' }), {
    kind: 'VENDIDA',
    publicId: 'ORD-1',
  });
  assert.equal(
    desenlaceDeRevision(enviado, { decision: 'PENDING', publicId: 'ORD-1' }).kind,
    'EN_PROCESO'
  );
  // Terminal cobrada pero el servidor ya contestó (no «sin respuesta»): solo la tarjeta.
  const sinEfectivo = { ...enviado, sinRespuesta: false };
  assert.deepEqual(montosPorDevolver(sinEfectivo), { cash: 0, card: 600 });
  // Nada comprometido: nada que devolver.
  assert.deepEqual(montosPorDevolver(empieza('otra', nueva)), { cash: 0, card: 0 });
  assert.deepEqual(montosPorDevolver(null), { cash: 0, card: 0 });
});
