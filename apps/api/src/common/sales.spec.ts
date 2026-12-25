import { OrderStatus } from '@prisma/client';
import {
  SETTLEMENT_CHANNELS,
  SETTLEMENT_ORDERS,
  SETTLEMENT_ORDER_STATUSES,
  SOLD_ORDERS,
  SOLD_ORDER_STATUSES,
  SOLD_ORDER_STATUS_SQL,
  isSoldOrderStatus,
  netOfSales,
  orderCommission,
  orderStatusLabel,
  orderTicketRevenue,
  refundTicketPart,
  salesChannelLabel,
  salesFigures,
  settlementFigures,
  settlementRefundWhere,
  soldAtOf,
  soldAtWhere,
  sumOrderCommission,
  sumOrderRefunds,
} from './sales';

/**
 * Regla única de ventas (20-12-2026): venta = orden pagada que sigue en pie (COMPLETED o PARTIALLY_REFUNDED);
 * reembolsos = los COMPLETED de ESAS mismas órdenes; neto = bruto − comisión − esos reembolsos.
 */
describe('qué órdenes cuentan como venta', () => {
  it('la lista para SQL crudo es la misma', () => {
    expect(SOLD_ORDER_STATUS_SQL.sql).toBe("'COMPLETED', 'PARTIALLY_REFUNDED'");
    expect(SOLD_ORDERS).toEqual({ in: ['COMPLETED', 'PARTIALLY_REFUNDED'] });
  });

  it('completadas y con reembolso parcial; nada más', () => {
    expect([...SOLD_ORDER_STATUSES].sort()).toEqual(['COMPLETED', 'PARTIALLY_REFUNDED']);
    for (const status of Object.values(OrderStatus)) {
      const sold = status === 'COMPLETED' || status === 'PARTIALLY_REFUNDED';
      expect(isSoldOrderStatus(status)).toBe(sold);
    }
  });
});

describe('comisión de la orden', () => {
  it('lo guardado en la orden manda siempre, también el 0: no se reemplaza con la tasa de hoy', () => {
    expect(orderCommission({ totalAmount: '1000', commissionAmount: '120' })).toBe(120);
    expect(orderCommission({ totalAmount: '1000', commissionAmount: '0' })).toBe(0);
    expect(orderCommission({ totalAmount: '1000' })).toBe(0);
  });

  it('suma lo guardado en cada orden: una orden con 0 aporta 0', () => {
    expect(
      sumOrderCommission([
        { totalAmount: '1000', commissionAmount: '120' },
        { totalAmount: '500', commissionAmount: '0' },
      ])
    ).toBe(120);
  });
});

describe('reembolsos que restan', () => {
  it('suma los reembolsos que trae cada orden, aunque se procesaran otro día', () => {
    expect(
      sumOrderRefunds([
        { refunds: [{ amount: '500' }, { amount: '250.25' }] },
        { refunds: [] },
        {},
        { refunds: [{ amount: 100 }] },
      ])
    ).toBe(850.25);
  });
});

describe('cifras de venta del periodo', () => {
  it('orden con reembolso parcial: el bruto es la orden completa y el reembolso se resta una vez', () => {
    const partial = {
      totalAmount: '1740.96',
      commissionAmount: '0',
      refunds: [{ amount: '500' }],
    };
    expect(salesFigures([partial])).toEqual({
      gross: 1740.96,
      commission: 0,
      refunds: 500,
      net: 1240.96,
    });
  });

  it('con comisión guardada la comisión se descuenta aunque la tasa de la organización sea 0', () => {
    const stored = { totalAmount: '1000', commissionAmount: '150', refunds: [] };
    const figures = salesFigures([stored]);
    expect(figures.commission).toBe(150);
    expect(figures.net).toBe(850);
    expect(figures.net).not.toBe(figures.gross);
  });

  it('una comisión guardada de 0 es 0: no hay respaldo con la tasa actual de la organización', () => {
    const bare = { totalAmount: '1000', commissionAmount: '0', refunds: [] };
    expect(salesFigures([bare])).toMatchObject({ commission: 0, net: 1000 });
  });

  it('suma varias órdenes y redondea a centavos', () => {
    const rows = [
      { totalAmount: '100.10', commissionAmount: '10.01', refunds: [{ amount: '20.05' }] },
      { totalAmount: '200.20', commissionAmount: '0', refunds: [] },
    ];
    expect(salesFigures(rows)).toEqual({
      gross: 300.3,
      commission: 10.01,
      refunds: 20.05,
      net: 270.24,
    });
  });

  it('sin órdenes todo es cero', () => {
    expect(salesFigures([])).toEqual({ gross: 0, commission: 0, refunds: 0, net: 0 });
  });

  it('neto = bruto − comisión − reembolsos', () => {
    expect(netOfSales(12_000, 1_400, 300)).toBe(10_300);
  });
});

describe('nombres en español', () => {
  it('canal y estado con su nombre', () => {
    expect(salesChannelLabel('WEB')).toBe('Web');
    expect(salesChannelLabel('TAQUILLA')).toBe('Taquilla');
    expect(salesChannelLabel('NUEVO')).toBe('NUEVO');
    expect(orderStatusLabel('COMPLETED')).toBe('Completada');
    expect(orderStatusLabel('PARTIALLY_REFUNDED')).toBe('Reembolso parcial');
    expect(orderStatusLabel('REFUNDED')).toBe('Reembolsada');
    expect(orderStatusLabel('RARO')).toBe('RARO');
  });
});

/**
 * Segunda regla, la de las liquidaciones (flujo de caja): una liquidación es dinero que se paga, así que cuenta lo
 * COBRADO en el periodo aunque hoy la orden esté reembolsada, y resta los reembolsos PROCESADOS en el periodo sea de
 * la edad que sea su orden. Cada orden y cada reembolso entra una sola vez. Parte del boleto (partidas − descuento),
 * no del total con cargos e IVA del comprador.
 */
describe('regla de liquidación (flujo de caja)', () => {
  const full = {
    totalAmount: '1160',
    discountAmount: '0',
    commissionAmount: '100',
    items: [{ subtotal: '1000' }],
  };

  it('cuenta las órdenes cobradas con boletos emitidos aunque hoy estén reembolsadas', () => {
    expect([...SETTLEMENT_ORDER_STATUSES].sort()).toEqual(
      ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'].sort()
    );
    // PENDING_REFUND nunca emitió boletos y su reembolso puede no registrarse: no entra a ninguna liquidación.
    expect(SETTLEMENT_ORDER_STATUSES).not.toContain('PENDING_REFUND');
    expect(SETTLEMENT_ORDER_STATUSES).not.toContain('PENDING');
    expect(SETTLEMENT_ORDER_STATUSES).not.toContain('CANCELLED');
    expect(SETTLEMENT_ORDER_STATUSES).not.toContain('FAILED');
  });

  it('la reventa y las cortesías no entran a la liquidación del promotor', () => {
    expect(SETTLEMENT_CHANNELS).toEqual({ notIn: ['RESALE', 'COURTESY'] });
  });

  it('el boleto de la orden son sus partidas menos el descuento, sin cargos ni IVA', () => {
    expect(orderTicketRevenue(full)).toBe(1000);
    expect(orderTicketRevenue({ ...full, discountAmount: '150' })).toBe(850);
    expect(orderTicketRevenue({ ...full, items: [] })).toBe(0);
  });

  it('de cada reembolso solo la parte del boleto: lo devuelto por cargos e IVA no lo puso el promotor', () => {
    // Reembolso total: el comprador recibe 1160 y el promotor devuelve su boleto, 1000.
    expect(refundTicketPart(full, 1160)).toBe(1000);
    // Reembolso de la mitad: la mitad del boleto.
    expect(refundTicketPart(full, 580)).toBe(500);
    // Con descuento el boleto cobrado es menor y el prorrateo lo respeta.
    expect(refundTicketPart({ ...full, totalAmount: '1010', discountAmount: '150' }, 1010)).toBe(
      850
    );
  });

  it('nunca devuelve más que el boleto ni más que el reembolso', () => {
    expect(refundTicketPart(full, 5000)).toBe(1000);
    expect(refundTicketPart({ ...full, totalAmount: '0' }, 100)).toBe(0);
    expect(refundTicketPart({ ...full, items: [] }, 100)).toBe(0);
  });

  it('bruto, comisión, reembolsos y neto: cada orden y cada reembolso cuenta una vez', () => {
    const refundedNow = {
      ...full,
      totalAmount: '580',
      commissionAmount: '50',
      items: [{ subtotal: '500' }],
    };
    const oldOrder = { ...full };
    const figures = settlementFigures(
      [full, refundedNow],
      [
        // Reembolso total de la orden de este periodo, hoy REFUNDED.
        { amount: '580', order: refundedNow },
        // Reembolso parcial de una orden de otro mes, procesado en este periodo.
        { amount: '232', order: oldOrder },
      ]
    );
    expect(figures).toEqual({ gross: 1500, commission: 150, refunds: 700, net: 650 });
  });

  it('una comisión guardada de 0 es 0: la tasa actual de la organización no entra', () => {
    const bare = { ...full, commissionAmount: '0' };
    expect(settlementFigures([bare], [])).toEqual({
      gross: 1000,
      commission: 0,
      refunds: 0,
      net: 1000,
    });
  });
});

describe('reembolsos de una liquidación', () => {
  it('los COMPLETED procesados en el periodo, solo de órdenes que sí entraron a una liquidación', () => {
    const period = { gte: new Date('2026-12-01T06:00:00Z'), lte: new Date('2027-01-01T05:59:59Z') };
    expect(settlementRefundWhere('org', period)).toEqual({
      status: 'COMPLETED',
      OR: [{ processedAt: period }, { processedAt: null, requestedAt: period }],
      order: {
        organizationId: 'org',
        status: SETTLEMENT_ORDERS,
        channel: SETTLEMENT_CHANNELS,
        // La muestra no es dinero.
        event: { esMuestra: false },
      },
    });
    expect(settlementRefundWhere('org', period, 'e1').order).toMatchObject({ eventId: 'e1' });
  });
});

describe('fecha de venta única', () => {
  it('la venta cae el día del pago; sin pago registrado, el de creación', () => {
    const range = { gte: new Date('2026-12-01T06:00:00Z'), lte: new Date('2026-12-31T05:59:59Z') };
    expect(soldAtWhere(range)).toEqual({
      OR: [{ completedAt: range }, { completedAt: null, createdAt: range }],
    });
    const paid = new Date('2026-12-10T10:00:00Z');
    const created = new Date('2026-12-09T10:00:00Z');
    expect(soldAtOf({ completedAt: paid, createdAt: created })).toBe(paid);
    expect(soldAtOf({ completedAt: null, createdAt: created })).toBe(created);
  });
});
