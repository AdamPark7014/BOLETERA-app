import { resumenLugares } from './admin.service';

const t = (row: string | null, seatNumber: string | null) => ({ section: 'X', row, seatNumber });

describe('resumenLugares: lugares de una orden en una línea', () => {
  it('una fila: «VIP · Fila H · 13 y 14»', () => {
    expect(
      resumenLugares([
        { quantity: 2, offer: { name: 'VIP' }, tickets: [t('H', '13'), t('H', '14')] },
      ])
    ).toBe('VIP · Fila H · 13 y 14');
  });

  it('varias filas: muestra tres y cuenta el resto', () => {
    expect(
      resumenLugares([
        {
          quantity: 5,
          offer: { name: 'Luneta' },
          tickets: [t('A', '1'), t('B', '2'), t('C', '3'), t('D', '4'), t('E', '5')],
        },
      ])
    ).toBe('Luneta · A-1, B-2, C-3 +2');
  });

  it('sin butacas numeradas: solo la zona', () => {
    expect(resumenLugares([{ quantity: 3, offer: { name: 'General' }, tickets: [] }])).toBe(
      'General'
    );
  });

  it('dos zonas: las cuenta', () => {
    expect(
      resumenLugares([
        { quantity: 1, offer: { name: 'VIP' }, tickets: [t('A', '1')] },
        { quantity: 1, offer: { name: 'Luneta' }, tickets: [t('A', '2')] },
      ])
    ).toBe('2 zonas · Fila A · 1 y 2');
  });

  it('sin renglones: null', () => {
    expect(resumenLugares([])).toBeNull();
  });
});
