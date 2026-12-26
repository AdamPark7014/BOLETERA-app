import { formatDate, formatEventDateTime } from './email-layout';

describe('hora en correos y boleto PDF', () => {
  const noche = new Date('2025-05-04T02:05:00.000Z');

  it('24 h, en la zona del recinto y sin «GMT-6»', () => {
    expect(formatEventDateTime(noche, 'America/Mexico_City')).toBe(
      'Sábado, 3 de mayo de 2025, 20:05'
    );
    expect(formatEventDateTime(noche, 'America/Cancun')).toBe('Sábado, 3 de mayo de 2025, 21:05');
    expect(formatEventDateTime(noche)).toBe('Sábado, 3 de mayo de 2025, 20:05');
  });

  it('medianoche es 00:00, no 24:00', () => {
    const medianoche = new Date('2025-05-04T06:00:00.000Z');
    expect(formatEventDateTime(medianoche)).toBe('Domingo, 4 de mayo de 2025, 00:00');
    expect(formatDate(medianoche)).toBe('4 de mayo de 2025 a las 00:00');
  });

  it('sin fecha o con zona inválida no truena', () => {
    expect(formatEventDateTime(null)).toBe('Por confirmar');
    expect(formatEventDateTime(noche, 'Zona/Falsa')).toBe('2025-05-04 02:05 UTC');
  });
});
