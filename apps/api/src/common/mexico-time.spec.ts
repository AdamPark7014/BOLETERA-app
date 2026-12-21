import {
  addMexicoDays,
  mexicoBound,
  mexicoDayStart,
  mexicoMonthBounds,
  mexicoMonthStart,
  mexicoWeekStart,
} from './mexico-time';

/** México no tiene horario de verano desde 2022: el día va de 06:00 a 06:00 UTC. */
describe('días en hora de México', () => {
  it('el día empieza a las 06:00 UTC', () => {
    expect(mexicoDayStart(new Date('2026-12-20T05:59:59Z')).toISOString()).toBe(
      '2026-12-19T06:00:00.000Z'
    );
    expect(mexicoDayStart(new Date('2026-12-20T06:00:00Z')).toISOString()).toBe(
      '2026-12-20T06:00:00.000Z'
    );
  });

  it('suma días completos desde el inicio de un día', () => {
    const start = mexicoDayStart(new Date('2026-12-20T18:00:00Z'));
    expect(addMexicoDays(start, 1).toISOString()).toBe('2026-12-21T06:00:00.000Z');
    expect(addMexicoDays(start, -6).toISOString()).toBe('2026-12-14T06:00:00.000Z');
  });

  it('la semana empieza el domingo a las 00:00 de México', () => {
    // 20-dic-2026 es domingo.
    expect(mexicoWeekStart(new Date('2026-12-20T20:00:00Z')).toISOString()).toBe(
      '2026-12-20T06:00:00.000Z'
    );
    // Sábado 19 en México (las 21:00 del sábado ya son domingo en UTC): sigue siendo la semana del 13.
    expect(mexicoWeekStart(new Date('2026-12-20T03:00:00Z')).toISOString()).toBe(
      '2026-12-13T06:00:00.000Z'
    );
  });

  it('el mes empieza el día 1 a las 00:00 de México', () => {
    expect(mexicoMonthStart(new Date('2026-12-01T05:00:00Z')).toISOString()).toBe(
      '2026-11-01T06:00:00.000Z'
    );
    expect(mexicoMonthStart(new Date('2026-12-15T12:00:00Z')).toISOString()).toBe(
      '2026-12-01T06:00:00.000Z'
    );
  });

  it('un mes completo: empieza el 1 y termina el último milisegundo del último día, hora de México', () => {
    const dec = mexicoMonthBounds(2026, 12);
    expect(dec.start.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(dec.end.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    expect(dec.nextStart.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    const feb = mexicoMonthBounds(2028, 2);
    expect(feb.end.toISOString()).toBe('2028-03-01T05:59:59.999Z');
  });
});

describe('límites escritos por una persona', () => {
  it('«AAAA-MM-DD» es el día completo de México; con hora se respeta', () => {
    expect(mexicoBound('2026-12-31', 'start')?.toISOString()).toBe('2026-12-31T06:00:00.000Z');
    expect(mexicoBound('2026-12-31', 'end')?.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    expect(mexicoBound('2026-12-31T12:00:00Z', 'end')?.toISOString()).toBe(
      '2026-12-31T12:00:00.000Z'
    );
  });

  it('una fecha que no existe se rechaza con 400', () => {
    expect(() => mexicoBound('no-es-fecha', 'start')).toThrow('Fecha no válida');
  });

  it('un día imposible (31 de febrero) también: no se corre al 3 de marzo en silencio', () => {
    expect(() => mexicoBound('2026-02-31', 'start')).toThrow('Fecha no válida');
    expect(() => mexicoBound('2026-13-01', 'end')).toThrow('Fecha no válida');
    expect(() => mexicoBound('2026-04-31', 'end')).toThrow('Fecha no válida');
    expect(mexicoBound('2028-02-29', 'start').toISOString()).toBe('2028-02-29T06:00:00.000Z');
  });
});
