const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  checkoutConflictFrom,
  checkoutConflictFromBody,
  totalChangedPrompt,
  splitRefund,
  refundScreenTexts,
  pendingRefundFromConflict,
  pendingRefundFromCancel,
  orderFailedNotice,
  reviewAdvice,
  reviewActionLabel,
  canResolveByHand,
  planForConflict,
  ORDER_PENDING_ADVICE,
  defaultMoney,
} = require('../dist/checkout-conflict.js');

describe('checkout-conflict: lectura del 409', () => {
  it('ORDER_TOTAL_CHANGED trae lo que el cajero veía y el total nuevo', () => {
    const c = checkoutConflictFrom(409, {
      statusCode: 409,
      code: 'ORDER_TOTAL_CHANGED',
      message: 'El total cambió',
      expectedTotal: 500,
      total: '575.5',
      currency: 'MXN',
    });
    assert.deepEqual(c, {
      kind: 'TOTAL_CHANGED',
      expectedTotal: 500,
      total: 575.5,
      currency: 'MXN',
    });
  });

  it('SETTLEMENT_REFUND_REQUIRED trae folio, monto, método y motivo', () => {
    const c = checkoutConflictFrom(409, {
      code: 'SETTLEMENT_REFUND_REQUIRED',
      publicId: 'BT-12',
      refundAmount: 1250,
      currency: 'MXN',
      paymentMethod: 'cash',
      reason: 'seat_lost',
      message: 'No se pudieron emitir los boletos. Devuelve $1,250.00 en efectivo al cliente',
    });
    assert.equal(c.kind, 'REFUND_REQUIRED');
    assert.equal(c.publicId, 'BT-12');
    assert.equal(c.refundAmount, 1250);
    assert.equal(c.paymentMethod, 'CASH');
    assert.equal(c.reason, 'seat_lost');
  });

  it('ORDER_FAILED trae el folio', () => {
    assert.deepEqual(
      checkoutConflictFrom(409, { code: 'ORDER_FAILED', publicId: 'BT-9', message: 'x' }),
      {
        kind: 'ORDER_FAILED',
        publicId: 'BT-9',
        message: 'x',
      }
    );
  });

  it('otro código, otro estado HTTP o cifras que no sirven no son este contrato', () => {
    assert.equal(checkoutConflictFrom(400, { code: 'ORDER_FAILED' }), null);
    assert.equal(checkoutConflictFrom(409, { code: 'OTRO' }), null);
    assert.equal(checkoutConflictFrom(409, 'texto'), null);
    assert.equal(
      checkoutConflictFrom(409, { code: 'ORDER_TOTAL_CHANGED', expectedTotal: 10 }),
      null
    );
    assert.equal(
      checkoutConflictFrom(409, { code: 'SETTLEMENT_REFUND_REQUIRED', refundAmount: 0 }),
      null
    );
    assert.equal(checkoutConflictFromBody(null), null);
  });

  it('una entrada de failures de offline/sync se lee sin estado HTTP', () => {
    const c = checkoutConflictFromBody({
      clientSaleId: 'a',
      code: 'ORDER_FAILED',
      publicId: 'BT-1',
    });
    assert.equal(c.kind, 'ORDER_FAILED');
  });
});

describe('checkout-conflict: total cambiado', () => {
  it('efectivo: antes y ahora, confirmar antes de cobrar, sin nada que devolver', () => {
    const p = totalChangedPrompt({ tender: 'CASH', expectedTotal: 500, total: 575 });
    assert.equal(p.title, 'El total cambió');
    assert.deepEqual(p.lines, [
      'Antes $500.00',
      'Ahora $575.00',
      'Confírmalo con el cliente antes de cobrar.',
    ]);
    assert.equal(p.confirmLabel, 'Cobrar $575.00');
    assert.equal(p.cancelLabel, 'Cancelar');
    assert.equal(p.refundOnCancel, null);
    assert.equal(p.difference, 75);
  });

  it('tarjeta: la terminal ya cobró, solo la diferencia o cancelar para devolver', () => {
    const p = totalChangedPrompt({ tender: 'CARD', expectedTotal: 500, total: 575 });
    assert.deepEqual(p.lines, [
      'La terminal ya cobró $500.00. El total ahora es $575.00: faltan $75.00.',
    ]);
    assert.equal(p.confirmLabel, 'Ya cobré los $75.00');
    assert.equal(p.cancelLabel, 'Cancelar y devolver $500.00');
    assert.equal(p.refundOnCancel, 500);
  });

  it('mixto: la diferencia sube el efectivo, la tarjeta ya cobró lo suyo', () => {
    const p = totalChangedPrompt({
      tender: 'MIXED',
      expectedTotal: 500,
      total: 575,
      cardAmount: 450,
    });
    assert.deepEqual(p.lines, [
      'La tarjeta ya cobró $450.00. El total ahora es $575.00: faltan $75.00 en efectivo.',
    ]);
    assert.equal(p.confirmLabel, 'Ya recibí los $75.00');
    assert.equal(p.cancelLabel, 'Cancelar y devolver $500.00');
    assert.equal(p.refundOnCancel, 500);
  });
});

describe('checkout-conflict: devolver', () => {
  it('reparte la devolución por efectivo y tarjeta', () => {
    assert.deepEqual(splitRefund(500, 'CASH'), { cash: 500, card: 0 });
    assert.deepEqual(splitRefund(500, 'CARD'), { cash: 0, card: 500 });
    assert.deepEqual(splitRefund(500, 'MIXED', 450), { cash: 50, card: 450 });
    assert.deepEqual(splitRefund(500, 'MIXED', 900), { cash: 0, card: 500 });
    assert.deepEqual(splitRefund(500, 'MIXED'), { cash: 500, card: 0 });
  });

  it('la pantalla dice Devuelve $X, reparte y nunca dice vendido', () => {
    const r = pendingRefundFromConflict(
      checkoutConflictFromBody({
        code: 'SETTLEMENT_REFUND_REQUIRED',
        publicId: 'BT-12',
        refundAmount: 500,
        currency: 'MXN',
        paymentMethod: 'CASH',
      }),
      'MIXED',
      450,
      '2026-12-21T17:00:00.000Z'
    );
    assert.equal(r.id, 'BT-12');
    assert.equal(r.origin, 'SERVER');
    const t = refundScreenTexts(r);
    assert.equal(t.title, 'Devuelve $500.00 al cliente');
    assert.equal(t.lead, 'La venta no se completó: no se emitieron boletos.');
    assert.equal(t.folio, 'Venta BT-12');
    assert.deepEqual(t.lines, [
      'Efectivo $50.00',
      'Tarjeta $450.00: anula el cobro en la terminal',
    ]);
    assert.equal(t.warning, 'No entregues boletos ni imprimas nada.');
    assert.equal(t.button, 'Ya lo devolví');
    assert.ok(!/vendid/i.test([t.title, t.lead, t.folio, ...t.lines, t.button].join(' ')));
  });

  it('cancelar con la terminal ya cobrada deja una devolución local', () => {
    const r = pendingRefundFromCancel(
      500,
      'CARD',
      500,
      'MXN',
      'local-1',
      '2026-12-21T17:00:00.000Z'
    );
    assert.equal(r.origin, 'TOTAL_CANCELLED');
    assert.equal(r.publicId, null);
    assert.equal(r.card, 500);
    assert.equal(refundScreenTexts(r).lead, 'Cancelaste la venta porque el total cambió.');
    assert.equal(refundScreenTexts(r).folio, null);
  });
});

describe('checkout-conflict: venta fallida y por revisar', () => {
  it('ORDER_FAILED con el cajero presente', () => {
    assert.equal(
      orderFailedNotice('CASH'),
      'Esa venta no se completó y no hubo cobro. Vuelve a cobrar.'
    );
    assert.equal(
      orderFailedNotice('CARD'),
      'Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla.'
    );
    assert.equal(orderFailedNotice('MIXED'), orderFailedNotice('CARD'));
  });

  it('qué hacer con una venta sin señal que el servidor no registró', () => {
    assert.equal(
      reviewAdvice(
        {
          kind: 'REFUND_REQUIRED',
          publicId: 'BT-1',
          refundAmount: 300,
          currency: 'MXN',
          paymentMethod: 'CASH',
          reason: null,
          message: null,
        },
        300
      ),
      'Devuelve $300.00 en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver».'
    );
    assert.equal(
      reviewAdvice({ kind: 'ORDER_FAILED', publicId: null, message: null }, 300),
      'La venta de $300.00 no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente.'
    );
    assert.equal(
      reviewAdvice(null, 300),
      'No se registró la venta de $300.00. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero.'
    );
  });

  it('el botón de cada venta de Por revisar', () => {
    const refund = checkoutConflictFromBody({
      code: 'SETTLEMENT_REFUND_REQUIRED',
      refundAmount: 300,
    });
    const changed = checkoutConflictFromBody({
      code: 'ORDER_TOTAL_CHANGED',
      expectedTotal: 300,
      total: 340,
    });
    assert.equal(reviewActionLabel(refund), 'Ya devolví');
    assert.equal(reviewActionLabel(changed), 'Confirmar $340.00 y enviar');
    assert.equal(reviewActionLabel(null), 'Ya la resolví');
    assert.equal(
      reviewActionLabel({ kind: 'ORDER_FAILED', publicId: null, message: null }),
      'Ya la resolví'
    );
  });

  it('el consejo depende de cómo pagó el cliente', () => {
    const refund = checkoutConflictFromBody({
      code: 'SETTLEMENT_REFUND_REQUIRED',
      refundAmount: 300,
    });
    assert.equal(
      reviewAdvice(refund, 300),
      'Devuelve $300.00 en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver».'
    );
    assert.equal(
      reviewAdvice(refund, 300, undefined, 'CARD'),
      'Anula el cobro de $300.00 en la terminal: no se pudieron emitir los boletos y la venta quedó «por devolver».'
    );
    assert.equal(
      reviewAdvice(refund, 300, undefined, 'MIXED'),
      'Devuelve $300.00 al cliente: anula en la terminal la parte de tarjeta y regresa el resto en efectivo. No se pudieron emitir los boletos y la venta quedó «por devolver».'
    );
    const changed = checkoutConflictFromBody({
      code: 'ORDER_TOTAL_CHANGED',
      expectedTotal: 300,
      total: 340,
    });
    assert.equal(
      reviewAdvice(changed, 300, undefined, 'CARD'),
      'El total cambió de $300.00 a $340.00. La terminal ya cobró $300.00: cobra $40.00 más en la terminal y avisa a tu supervisor.'
    );
    assert.equal(
      reviewAdvice(changed, 300, undefined, 'MIXED'),
      'El total cambió de $300.00 a $340.00. Cobra $40.00 más en efectivo y avisa a tu supervisor.'
    );
    const failed = { kind: 'ORDER_FAILED', publicId: null, message: null };
    assert.equal(
      reviewAdvice(failed, 80, undefined, 'CARD'),
      'La venta de $80.00 no se completó y no se registró. La terminal ya cobró: véndela otra vez sin cobrar de nuevo o anula el cobro y devuelve lo cobrado.'
    );
    assert.equal(
      reviewAdvice(null, 80, undefined, 'CARD'),
      'No se registró la venta de $80.00. El cliente ya pagó: avisa a tu supervisor antes de devolverle el dinero o anular el cobro en la terminal.'
    );
  });

  it('ORDER_PENDING: sigue en proceso, no se devuelve ni se cobra, no se marca como resuelta', () => {
    const pending = checkoutConflictFromBody({
      code: 'ORDER_PENDING',
      publicId: 'BT-9',
      message: 'x',
    });
    assert.deepEqual(pending, { kind: 'ORDER_PENDING', publicId: 'BT-9', message: 'x' });
    assert.equal(
      ORDER_PENDING_ADVICE,
      'La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola.'
    );
    assert.equal(reviewAdvice(pending, 500, undefined, 'CARD'), ORDER_PENDING_ADVICE);
    assert.equal(reviewActionLabel(pending), 'Reintentar ahora');
    assert.equal(canResolveByHand(pending), false);
    assert.equal(canResolveByHand(null), true);
    assert.equal(canResolveByHand({ kind: 'ORDER_FAILED', publicId: null, message: null }), true);
    const plan = planForConflict(
      pending,
      { tender: 'CARD', expectedTotal: 500 },
      '2026-12-21T17:00:00.000Z'
    );
    assert.deepEqual(plan, { type: 'IN_PROGRESS', notice: ORDER_PENDING_ADVICE });
  });

  it('el dinero de respaldo es $1,250.00', () => {
    assert.equal(defaultMoney(1250), '$1,250.00');
    assert.equal(defaultMoney(0.5), '$0.50');
  });
});
