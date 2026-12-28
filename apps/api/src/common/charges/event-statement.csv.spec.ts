import { CSV_BOM } from '../csv';
import { statementCsv, type EventStatement } from './event-statement.service';

/**
 * El CSV del estado de cuenta lo abre Excel: una zona o un concepto que empiece con = + - @ se ejecutaría como fórmula.
 * Los importes no cambian: siguen con dos decimales y un negativo sigue siendo un número, no texto.
 */
function statement(over: Partial<EventStatement> = {}): EventStatement {
  return {
    eventId: 'e1',
    eventTitle: 'Concierto',
    startsAt: new Date('2027-01-08T02:00:00Z'),
    currency: 'MXN',
    zones: [{ zone: '=HIPERVINCULO("http://x")', channel: 'WEB', tickets: 2, amount: 1000 }],
    rows: [
      { key: 'TICKET_SALES', label: 'Venta de boletos', amount: 1000, count: 2 },
      { key: 'COMMISSION', label: '+Comisión de Black Ticket', amount: -100 },
      { key: 'REFUNDS', label: 'Reembolsos (parte del boleto)', amount: -1740.96, vat: 0 },
      { key: 'FEE_X', label: 'Cargo, con coma', amount: 160, vat: 25.6, info: true },
    ],
    fees: [],
    courtesies: 0,
    ticketsSold: 2,
    gross: 1000,
    net: 0,
    reserve: { amount: 0, releaseAt: new Date('2027-04-08T02:00:00Z') },
    generatedAt: new Date('2027-01-09T00:00:00Z'),
    ...over,
  };
}

describe('statementCsv', () => {
  const lines = statementCsv(statement()).split('\n');

  it('conserva el BOM para Excel en español', () => {
    expect(lines[0].startsWith(CSV_BOM)).toBe(true);
  });

  it('neutraliza zonas y conceptos que empiezan con = + - @', () => {
    expect(lines.some((l) => l.startsWith(`"'=HIPERVINCULO(""http://x"")",`))).toBe(true);
    expect(lines).toContain("'+Comisión de Black Ticket,,-100.00,0.00,");
  });

  it('no cambia ningún importe: dos decimales y los negativos intactos', () => {
    expect(lines).toContain('Venta de boletos,2,1000.00,0.00,');
    expect(lines).toContain('Reembolsos,,-1740.96,0.00,');
    expect(lines).toContain('"Cargo, con coma",,160.00,25.60,sí');
  });

  it('el canal sale con su nombre', () => {
    expect(lines.some((l) => l.includes(',Web,2,1000.00'))).toBe(true);
  });
});
