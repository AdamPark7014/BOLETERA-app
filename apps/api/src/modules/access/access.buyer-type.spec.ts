import { buildTicketPayload } from './access.flow';

const base = {
  id: 't1',
  code: 'ABC123',
  status: 'SOLD',
  eventId: 'evt-1',
  event: { title: 'Concierto' },
  offer: { name: 'Platea', zone: 'PLATEA' },
  section: 'A',
  row: '3',
  seatNumber: '7',
  buyerName: 'Ana',
} as Parameters<typeof buildTicketPayload>[0];

describe('buildTicketPayload · tipo de comprador en la puerta', () => {
  it('boleto general: sin tipo ni nota', () => {
    const p = buildTicketPayload({
      ...base,
      orderItem: { buyerTypeName: null, buyerTypeDoorNote: null },
    });
    expect(p.ticketType).toBe('Platea');
    expect(p.buyerType).toBeNull();
    expect(p.doorNote).toBeNull();
  });

  it('boleto con tipo: etiqueta «Zona · Tipo» y la nota a revisar', () => {
    const p = buildTicketPayload({
      ...base,
      orderItem: { buyerTypeName: 'INAPAM', buyerTypeDoorNote: 'Credencial INAPAM vigente' },
    });
    expect(p.ticketType).toBe('Platea · INAPAM');
    expect(p.buyerType).toBe('INAPAM');
    expect(p.doorNote).toBe('Credencial INAPAM vigente');
  });

  it('tipo sin nota: la puerta igual recibe un aviso', () => {
    const p = buildTicketPayload({
      ...base,
      orderItem: { buyerTypeName: 'Niño', buyerTypeDoorNote: null },
    });
    expect(p.doorNote).toBe('Boleto Niño: verifica que corresponda.');
  });
});
