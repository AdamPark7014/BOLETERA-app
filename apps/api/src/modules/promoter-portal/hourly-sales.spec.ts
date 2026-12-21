import { HOURLY_DAYS_BACK, assembleHourly, hourlyWindow } from './hourly-sales';

/** «Ritmo de venta» del promotor: la serie por hora corta el día en hora de México, no en la del servidor. */
describe('ventas por hora · ventana y armado', () => {
  it('«ahora» se lee en hora de México (UTC−6, sin horario de verano)', () => {
    // 00:30 UTC del 21 = 18:30 del 20 en México.
    const w = hourlyWindow(new Date('2026-12-21T00:30:00Z'));
    expect(w.today).toBe('2026-12-20');
    expect(w.hour).toBe(18);
    // 05:59 UTC = 23:59 del día anterior; 06:00 UTC ya es el día nuevo.
    expect(hourlyWindow(new Date('2026-12-21T05:59:59Z'))).toMatchObject({
      today: '2026-12-20',
      hour: 23,
    });
    expect(hourlyWindow(new Date('2026-12-21T06:00:00Z'))).toMatchObject({
      today: '2026-12-21',
      hour: 0,
    });
  });

  it('la serie arranca a las 00:00 de México de hace 7 días (06:00 UTC)', () => {
    const w = hourlyWindow(new Date('2026-12-21T15:00:00Z'));
    expect(HOURLY_DAYS_BACK).toBe(7);
    expect(w.start.toISOString()).toBe('2026-12-14T06:00:00.000Z');
  });

  it('arma día y hora de pared desde la hora truncada, ordena y redondea el dinero', () => {
    const w = hourlyWindow(new Date('2026-12-21T15:00:00Z'));
    const out = assembleHourly(
      [
        { hour: new Date('2026-12-21T09:00:00Z'), orders: 1n, tickets: 2n, revenue: '300.456' },
        { hour: new Date('2026-12-20T23:00:00Z'), orders: 4, tickets: 9, revenue: 1200 },
        { hour: new Date('2026-12-21T00:00:00Z'), orders: 1n, tickets: 1n, revenue: null },
      ],
      w
    );
    expect(out).toMatchObject({ timezone: 'America/Mexico_City', today: '2026-12-21', hour: 9 });
    expect(out.rows).toEqual([
      { day: '2026-12-20', hour: 23, orders: 4, tickets: 9, revenue: 1200 },
      { day: '2026-12-21', hour: 0, orders: 1, tickets: 1, revenue: 0 },
      { day: '2026-12-21', hour: 9, orders: 1, tickets: 2, revenue: 300.46 },
    ]);
  });

  it('descarta filas sin fecha válida en vez de romper el resumen', () => {
    const w = hourlyWindow(new Date('2026-12-21T15:00:00Z'));
    const out = assembleHourly(
      [
        { hour: null as never, orders: 1n, tickets: 1n, revenue: 1 },
        { hour: new Date('nope'), orders: 1n, tickets: 1n, revenue: 1 },
      ],
      w
    );
    expect(out.rows).toEqual([]);
  });
});
