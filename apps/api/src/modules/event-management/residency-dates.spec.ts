import { residencyStarts } from './residency-dates';

const TIJUANA = 'America/Tijuana';
const CANCUN = 'America/Cancun';
const MADRID = 'Europe/Madrid';

const isos = (dates: Date[]) => dates.map((d) => d.toISOString());

describe('residencyStarts: fechas de una residencia en la hora del recinto', () => {
  it('semanal en Tijuana: el reloj sigue siendo 20:00 aunque cambie el horario (8-mar-2026)', () => {
    // 7-mar 20:00 PST (UTC-8) = 8-mar 04:00Z; 14-mar 20:00 ya en PDT (UTC-7) = 15-mar 03:00Z.
    const out = residencyStarts({
      start: new Date('2026-03-08T04:00:00.000Z'),
      frequency: 'weekly',
      count: 3,
      zone: TIJUANA,
    });
    expect(isos(out)).toEqual([
      '2026-03-08T04:00:00.000Z',
      '2026-03-15T03:00:00.000Z',
      '2026-03-22T03:00:00.000Z',
    ]);
  });

  it('diaria en Tijuana al terminar el horario de verano (1-nov-2026)', () => {
    const out = residencyStarts({
      start: new Date('2026-10-31T03:00:00.000Z'), // 30-oct 20:00 PDT
      frequency: 'daily',
      count: 4,
      zone: TIJUANA,
    });
    expect(isos(out)).toEqual([
      '2026-10-31T03:00:00.000Z',
      '2026-11-01T03:00:00.000Z', // 31-oct 20:00 PDT
      '2026-11-02T04:00:00.000Z', // 1-nov 20:00 PST
      '2026-11-03T04:00:00.000Z',
    ]);
  });

  it('Cancún y Madrid conservan su reloj', () => {
    const cancun = residencyStarts({
      start: new Date('2026-12-23T01:30:00.000Z'), // 22-dic 20:30 en Cancún
      frequency: 'biweekly',
      count: 2,
      zone: CANCUN,
    });
    expect(isos(cancun)).toEqual(['2026-12-23T01:30:00.000Z', '2027-01-06T01:30:00.000Z']);
    const madrid = residencyStarts({
      start: new Date('2027-03-26T19:00:00.000Z'), // 20:00 CET
      frequency: 'weekly',
      count: 2,
      zone: MADRID,
    });
    // 28-mar-2027 cambia a CEST: el 2.º viernes (2-abr) es 20:00 CEST = 18:00Z.
    expect(isos(madrid)).toEqual(['2027-03-26T19:00:00.000Z', '2027-04-02T18:00:00.000Z']);
  });

  it('mensual conserva el día y no se salta de mes', () => {
    const out = residencyStarts({
      start: new Date('2026-12-31T04:00:00.000Z'), // 30-dic 20:00 Tijuana
      frequency: 'monthly',
      count: 3,
      zone: TIJUANA,
    });
    expect(isos(out)).toEqual([
      '2026-12-31T04:00:00.000Z',
      '2027-01-31T04:00:00.000Z', // 30-ene 20:00 PST
      '2027-03-01T04:00:00.000Z', // 28-feb 20:00 PST (28 es el último día; marzo no se salta)
    ]);
  });

  it('las excepciones se comparan por día del recinto y se completa el conteo', () => {
    const out = residencyStarts({
      start: new Date('2026-12-23T04:00:00.000Z'), // 22-dic 20:00 Tijuana
      frequency: 'daily',
      count: 3,
      zone: TIJUANA,
      // 23-dic 20:00 Tijuana = 24-dic 04:00Z: en UTC ya es 24, en el recinto es 23.
      exceptions: ['2026-12-24T04:00:00.000Z'],
    });
    expect(isos(out)).toEqual([
      '2026-12-23T04:00:00.000Z',
      '2026-12-25T04:00:00.000Z',
      '2026-12-26T04:00:00.000Z',
    ]);
  });

  it('fecha inválida o conteo cero no truenan', () => {
    expect(
      residencyStarts({
        start: new Date('nada'),
        frequency: 'daily',
        count: 3,
        zone: TIJUANA,
      })
    ).toEqual([]);
    expect(
      residencyStarts({
        start: new Date('2026-12-23T04:00:00.000Z'),
        frequency: 'daily',
        count: 0,
        zone: TIJUANA,
      })
    ).toEqual([]);
  });
});
