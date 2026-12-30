import { gateFromRules, resolveTicketGate, walletTicketFields } from './ticket-wallet-fields';

describe('ticket-wallet-fields', () => {
  const zones = [
    { name: 'Puerta Norte', slug: 'norte' },
    { name: 'Puerta Sur', slug: 'sur' },
  ];

  it('resuelve puerta por slug de oferta', () => {
    expect(resolveTicketGate(null, 'norte', zones)).toBe('Puerta Norte');
  });

  it('resuelve puerta por nombre de sección', () => {
    expect(resolveTicketGate('Puerta Sur', null, zones)).toBe('Puerta Sur');
  });

  it('devuelve null si no hay coincidencia', () => {
    expect(resolveTicketGate('Platea', 'ga', zones)).toBeNull();
    expect(resolveTicketGate('Platea', 'ga', [])).toBeNull();
  });

  it('walletTicketFields expone holderName y gate', () => {
    expect(
      walletTicketFields({ buyerName: ' Ana Pérez ', section: 'Puerta Norte' }, 'norte', zones)
    ).toEqual({ holderName: 'Ana Pérez', gate: 'Puerta Norte' });
    expect(walletTicketFields({ buyerName: '   ', section: null }, null, zones)).toEqual({
      holderName: null,
      gate: null,
    });
  });
});

describe('puerta del boleto según las reglas del evento', () => {
  const evento = (gates: object) => ({ access: { gates } });
  const reparto = evento({
    a: { label: 'Puerta Norte', allowedZones: ['vip'] },
    b: { label: 'Sur', allowedZones: ['general'] },
    c: { label: 'Oriente', allowedZones: ['general'] },
  });

  it('dice la puerta, o las puertas, que lo reciben', () => {
    expect(gateFromRules('A', 'vip', reparto)).toBe('Norte');
    expect(gateFromRules('A', 'general', reparto)).toBe('Sur o Oriente');
    expect(walletTicketFields({ section: 'A' }, 'vip', [], reparto).gate).toBe('Norte');
  });

  it('calla si entra por cualquiera, si ninguna lo recibe o si la regla es por tipo de boleto', () => {
    expect(gateFromRules('A', 'vip', {})).toBeNull();
    expect(gateFromRules('A', 'vip', evento({ a: { label: 'Norte' } }))).toBeNull();
    expect(gateFromRules('A', 'palcos', reparto)).toBeNull();
    expect(
      gateFromRules(
        'A',
        'vip',
        evento({ a: { label: 'Norte', allowedTicketTypes: ['X'] }, b: { label: 'Sur' } })
      )
    ).toBeNull();
  });
});
