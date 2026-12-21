import { BadRequestException } from '@nestjs/common';
import {
  SALES_DAILY_MAX_DAYS,
  assembleSalesDaily,
  centsToPesos,
  mexicoDateKey,
  resolveSalesDailyWindow,
  type SalesDailyDbRow,
} from './sales-by-day';

const row = (
  day: string,
  orders: number,
  gross: number,
  commission = 0,
  refunds = 0
): SalesDailyDbRow => ({
  day,
  orders,
  gross_cents: gross,
  commission_cents: commission,
  refund_cents: refunds,
});

/** 20:30 del 20 de diciembre de 2026 en México (ya es 21 en UTC). */
const NOW = new Date('2026-12-21T02:30:00Z');

describe('venta por día · ventana de la consulta', () => {
  it('30 días = hoy y los 29 anteriores, desde las 00:00 de México hasta ahora (la ventana de Reportes)', () => {
    const w = resolveSalesDailyWindow({ days: '30' }, NOW);
    expect(w.start.toISOString()).toBe('2026-11-21T06:00:00.000Z');
    expect(w.end).toEqual(NOW);
    expect(w.dayCount).toBe(30);
    expect(w.firstDayStart.toISOString()).toBe('2026-11-21T06:00:00.000Z');
  });

  it('sin parámetros son 30 días; 7 y 90 también valen', () => {
    expect(resolveSalesDailyWindow({}, NOW).dayCount).toBe(30);
    expect(resolveSalesDailyWindow({ days: '7' }, NOW).dayCount).toBe(7);
    expect(resolveSalesDailyWindow({ days: '90' }, NOW).dayCount).toBe(90);
  });

  it('medianoche: el último milisegundo de un día de México sigue siendo de ese día; el siguiente ya es el nuevo', () => {
    const last = resolveSalesDailyWindow({ days: '7' }, new Date('2026-12-21T05:59:59.999Z'));
    expect(mexicoDateKey(last.end)).toBe('2026-12-20');
    expect(last.start.toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(last.dayCount).toBe(7);
    const first = resolveSalesDailyWindow({ days: '7' }, new Date('2026-12-21T06:00:00.000Z'));
    expect(mexicoDateKey(first.end)).toBe('2026-12-21');
    expect(first.start.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(first.dayCount).toBe(7);
  });

  it('cambio de año y de mes sin saltarse días', () => {
    const w = resolveSalesDailyWindow({ days: '7' }, new Date('2027-01-03T18:00:00Z'));
    const report = assembleSalesDaily([], w);
    expect(report.series.map((p) => p.date)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  it('«AAAA-MM-DD» son días completos de México, como en reports/sales', () => {
    const w = resolveSalesDailyWindow({ from: '2026-12-01', to: '2026-12-31' }, NOW);
    expect(w.start.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(w.end.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    expect(w.dayCount).toBe(31);
  });

  it('rechaza lo que no se puede acotar', () => {
    const bad = (q: Parameters<typeof resolveSalesDailyWindow>[0]) =>
      expect(() => resolveSalesDailyWindow(q, NOW)).toThrow(BadRequestException);
    bad({ days: '15' });
    bad({ days: 'abc' });
    bad({ days: '-7' });
    bad({ from: '2026-12-01' });
    bad({ to: '2026-12-01' });
    bad({ days: '7', from: '2026-12-01', to: '2026-12-05' });
    bad({ from: '2026-12-05', to: '2026-12-01' });
    bad({ from: '2026-02-31', to: '2026-03-05' });
    bad({ from: 'ayer', to: 'hoy' });
    bad({ from: '2026-01-01', to: '2026-12-31' });
    // Fechas absurdas: 400, no un 500 de Postgres ni una serie vacía.
    bad({ from: '-271821-04-20T00:00:00Z', to: '-271821-04-20T00:00:00Z' });
    bad({ from: '0000-01-01T00:00:00Z', to: '0000-01-02T00:00:00Z' });
    bad({ from: '1999-12-31', to: '2000-01-02' });
    bad({ from: '2099-01-01', to: '2099-01-05' });
    expect(SALES_DAILY_MAX_DAYS).toBeGreaterThanOrEqual(90);
  });
});

describe('venta por día · armado de la serie', () => {
  const window = resolveSalesDailyWindow({ days: '7' }, NOW);

  it('un punto por día de México y cero donde no hubo venta', () => {
    const report = assembleSalesDaily(
      [row('2026-12-16', 2, 150_000), row('2026-12-20', 1, 33_480)],
      window
    );
    expect(report.days).toBe(7);
    expect(report.from).toBe('2026-12-14');
    expect(report.to).toBe('2026-12-20');
    expect(report.timezone).toBe('America/Mexico_City');
    expect(report.series.map((p) => [p.date, p.orders, p.amount])).toEqual([
      ['2026-12-14', 0, '0.00'],
      ['2026-12-15', 0, '0.00'],
      ['2026-12-16', 2, '1500.00'],
      ['2026-12-17', 0, '0.00'],
      ['2026-12-18', 0, '0.00'],
      ['2026-12-19', 0, '0.00'],
      ['2026-12-20', 1, '334.80'],
    ]);
  });

  it('la suma de los días es exactamente el total (centavos enteros, sin errores de coma flotante)', () => {
    // 0.10 + 0.20 en coma flotante da 0.30000000000000004: en centavos enteros da 30.
    const report = assembleSalesDaily(
      [row('2026-12-14', 1, 10), row('2026-12-15', 1, 20), row('2026-12-16', 3, 1_999_999_999_99)],
      window
    );
    const sumCents = report.series.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
    expect(centsToPesos(sumCents)).toBe(report.totals.amount);
    expect(report.totals.amount).toBe('2000000000.29');
    expect(report.totals.orders).toBe(5);
  });

  it('neto = venta − comisión − reembolsos de esas órdenes, por día y en el total', () => {
    const report = assembleSalesDaily(
      [
        // Orden de $1,740.96 con $500 devueltos y $87.05 de comisión: cuenta completa en venta, neto menor.
        row('2026-12-19', 1, 174_096, 8_705, 50_000),
        row('2026-12-20', 2, 100_000, 5_000, 0),
      ],
      window
    );
    const d19 = report.series.find((p) => p.date === '2026-12-19')!;
    expect(d19.amount).toBe('1740.96');
    expect(d19.net).toBe('1153.91');
    expect(report.totals).toEqual({
      orders: 3,
      amount: '2740.96',
      commission: '137.05',
      refunds: '500.00',
      net: '2103.91',
    });
    const sumNet = report.series.reduce((s, p) => s + Math.round(Number(p.net) * 100), 0);
    expect(centsToPesos(sumNet)).toBe(report.totals.net);
  });

  it('acepta los bigint de Postgres', () => {
    const report = assembleSalesDaily(
      [{ ...row('2026-12-20', 0, 0), orders: BigInt(4), gross_cents: BigInt(250_050) }],
      window
    );
    expect(report.totals.orders).toBe(4);
    expect(report.totals.amount).toBe('2500.50');
  });

  it('sin ventas todo es cero, también el neto', () => {
    const report = assembleSalesDaily([], window);
    expect(report.totals).toEqual({
      orders: 0,
      amount: '0.00',
      commission: '0.00',
      refunds: '0.00',
      net: '0.00',
    });
  });

  it('centavos a pesos', () => {
    expect(centsToPesos(0)).toBe('0.00');
    expect(centsToPesos(5)).toBe('0.05');
    expect(centsToPesos(100)).toBe('1.00');
    expect(centsToPesos(123_456_789)).toBe('1234567.89');
    expect(centsToPesos(-250)).toBe('-2.50');
  });
});
