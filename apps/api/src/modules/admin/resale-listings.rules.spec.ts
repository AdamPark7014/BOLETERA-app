import { BadRequestException } from '@nestjs/common';
import {
  MARKUP_ALERT_PERCENT,
  clampListLimit,
  compareByMarkup,
  markupPercent,
  parseStatusFilter,
  totalsOf,
  type ListingFact,
} from './resale-listings.rules';

const fact = (over: Partial<ListingFact>): ListingFact => ({
  status: 'ACTIVE',
  asking: 1000,
  original: 1000,
  offers: 0,
  ...over,
});

describe('Reventa · filtros', () => {
  it('sin estado o ALL trae todos; un estado válido se acepta sin importar mayúsculas', () => {
    expect(parseStatusFilter(undefined)).toBe('ALL');
    expect(parseStatusFilter('all')).toBe('ALL');
    expect(parseStatusFilter('sold')).toBe('SOLD');
  });

  it('un estado desconocido es error y no un filtro vacío', () => {
    expect(() => parseStatusFilter('PENDING')).toThrow(BadRequestException);
  });

  it('el límite va de 1 a 100 y por omisión son 50', () => {
    expect(clampListLimit(undefined)).toBe(50);
    expect(clampListLimit('0')).toBe(50);
    expect(clampListLimit('500')).toBe(100);
    expect(clampListLimit('20')).toBe(20);
  });
});

describe('Reventa · sobreprecio', () => {
  it('se mide contra el precio original, con un decimal', () => {
    expect(markupPercent(1650, 1060.2)).toBe(55.6);
    expect(markupPercent(540, 580.32)).toBe(-6.9);
    expect(markupPercent(870.48, 870.48)).toBe(0);
  });

  it('sin precio original no hay sobreprecio', () => {
    expect(markupPercent(500, 0)).toBeNull();
    expect(markupPercent(Number.NaN, 100)).toBeNull();
  });

  it('solo cuenta como alto un anuncio activo que pasa del umbral (justo en el umbral no)', () => {
    const t = totalsOf([
      fact({ asking: 1000 * (1 + MARKUP_ALERT_PERCENT / 100) }),
      fact({ asking: 1201 }),
      fact({ asking: 2000, status: 'SOLD' }),
      fact({ asking: 2000, status: 'CANCELLED' }),
      fact({ asking: 900, offers: 3 }),
    ]);
    expect(t.highMarkup).toBe(1);
    expect(t.listed).toBe(5);
    expect(t.byStatus).toEqual({ ACTIVE: 3, SOLD: 1, CANCELLED: 1, EXPIRED: 0, DELISTED: 0 });
    expect(t.offersReceived).toBe(3);
  });

  it('ordena del mayor sobreprecio al menor, sin original al final y a igual sobreprecio el más nuevo', () => {
    const d = (n: number) => new Date(Date.UTC(2026, 11, n));
    const rows = [
      { id: 'a', markup: 10, listedAt: d(1) },
      { id: 'b', markup: null, listedAt: d(5) },
      { id: 'c', markup: 56, listedAt: d(2) },
      { id: 'd', markup: 10, listedAt: d(9) },
    ];
    expect(rows.sort(compareByMarkup).map((r) => r.id)).toEqual(['c', 'd', 'a', 'b']);
  });
});
