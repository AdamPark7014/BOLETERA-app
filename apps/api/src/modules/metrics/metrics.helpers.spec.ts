import { bucketAt } from './metrics.service';
import {
  aggregateTimeSeries,
  calendarDaysUntil,
  netOfSales,
  paceRiskLevel,
  parseMetricsRange,
  sumOrderCommission,
} from './metrics.helpers';

describe('parseMetricsRange', () => {
  it('los días transcurridos nunca pasan de los días del periodo', () => {
    // Periodo de 30 días que terminó hace un rato: antes daba 31 de 30 y la
    // proyección de cierre salía por debajo de lo ya vendido.
    const now = new Date('2026-11-15T12:00:00Z');
    const range = parseMetricsRange('2026-10-15T00:00:00Z', '2026-11-14T00:00:00Z', now);
    expect(range.daysInPeriod).toBe(30);
    expect(range.daysElapsed).toBe(30);
  });

  it('a mitad de periodo cuenta los días reales', () => {
    const now = new Date('2026-11-10T12:00:00Z');
    const range = parseMetricsRange('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', now);
    expect(range.daysElapsed).toBe(10);
  });
});

describe('paceRiskLevel', () => {
  it('≤ −30 % es crítico, de −10 % a −30 % atención, lo demás en ritmo', () => {
    expect(paceRiskLevel(-0.58)).toBe('critical');
    expect(paceRiskLevel(-0.3)).toBe('critical');
    expect(paceRiskLevel(-0.296)).toBe('critical'); // se muestra «−30 %»: no puede salir como atención
    expect(paceRiskLevel(-0.2949)).toBe('at_risk');
    expect(paceRiskLevel(-0.1)).toBe('at_risk');
    expect(paceRiskLevel(-0.0949)).toBe('on_track');
    expect(paceRiskLevel(0)).toBe('on_track');
    expect(paceRiskLevel(0.2)).toBe('on_track');
  });
});

describe('cubos de tiempo en hora de México', () => {
  it('las horas usan reloj de 24 h: las 15:30 no caen en el cubo de las 03:00', () => {
    const pm = aggregateTimeSeries(
      [{ at: new Date('2026-12-16T21:30:00Z'), value: 1 }],
      'hour',
      'orders',
      'Órdenes'
    );
    expect(pm.points[0].bucket).toBe('2026-12-16T15:00:00.000Z');
    const midnight = aggregateTimeSeries(
      [{ at: new Date('2026-12-16T06:30:00Z'), value: 1 }],
      'hour',
      'orders',
      'Órdenes'
    );
    expect(midnight.points[0].bucket).toBe('2026-12-16T00:00:00.000Z');
  });

  it('el día es el de México, no el UTC', () => {
    // 01:30 UTC del 17 = 19:30 del 16 en México.
    const day = aggregateTimeSeries(
      [{ at: new Date('2026-12-17T01:30:00Z'), value: 5 }],
      'day',
      'revenue',
      'Ingresos'
    );
    expect(day.points).toEqual([{ bucket: '2026-12-16', value: 5 }]);
  });

  it('la semana empieza en lunes y cruza el cambio de mes sin recortarse al día 1', () => {
    // Miércoles 2 de diciembre de 2026 → lunes 30 de noviembre.
    const week = aggregateTimeSeries(
      [
        { at: new Date('2026-12-02T18:00:00Z'), value: 1 },
        { at: new Date('2026-11-30T18:00:00Z'), value: 2 },
        { at: new Date('2026-12-07T18:00:00Z'), value: 4 },
      ],
      'week',
      'orders',
      'Órdenes'
    );
    expect(week.points).toEqual([
      { bucket: '2026-11-30', value: 3 },
      { bucket: '2026-12-07', value: 4 },
    ]);
  });
});

describe('calendarDaysUntil', () => {
  const now = new Date('2026-12-16T16:00:00Z'); // 10:00 en México

  it('cuenta días de calendario de México', () => {
    // 02:00 UTC del 17 = 20:00 del 16 en México: es HOY, no «mañana».
    expect(calendarDaysUntil(new Date('2026-12-17T02:00:00Z'), now)).toBe(0);
    expect(calendarDaysUntil(new Date('2026-12-18T02:00:00Z'), now)).toBe(1);
    expect(calendarDaysUntil(new Date('2026-12-16T02:00:00Z'), now)).toBe(-1);
  });
});

describe('neto del organizador', () => {
  it('usa la comisión guardada en cada orden y la tasa de la organización solo si falta', () => {
    const commission = sumOrderCommission(
      [
        { totalAmount: '1000', commissionAmount: '120' },
        { totalAmount: '500', commissionAmount: '0' },
      ],
      0.1
    );
    expect(commission).toBe(120 + 50);
  });

  it('neto = bruto − comisión − reembolsos', () => {
    expect(netOfSales(12_000, 1_400, 300)).toBe(10_300);
  });
});

describe('bucketAt (orden en la gráfica)', () => {
  const range = { from: new Date('2026-12-13T00:00:00Z'), to: new Date('2026-12-20T00:00:00Z') };

  it('usa el cobro si cae dentro del periodo', () => {
    const paid = new Date('2026-12-15T10:00:00Z');
    expect(
      bucketAt({ completedAt: paid, createdAt: new Date('2026-12-15T09:00:00Z') }, range)
    ).toBe(paid);
  });

  it('usa la creación si el cobro quedó fuera del periodo', () => {
    const created = new Date('2026-12-14T10:00:00Z');
    expect(
      bucketAt({ completedAt: new Date('2026-12-09T10:00:00Z'), createdAt: created }, range)
    ).toBe(created);
  });

  it('usa la creación si no hay cobro', () => {
    const created = new Date('2026-12-16T10:00:00Z');
    expect(bucketAt({ completedAt: null, createdAt: created }, range)).toBe(created);
  });
});
