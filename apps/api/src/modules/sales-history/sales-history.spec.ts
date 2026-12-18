import { buyerFilter } from './sales-history.service';

describe('buyerFilter', () => {
  it('sin búsqueda no filtra', () => {
    expect(buyerFilter('  ')).toEqual({ AND: [] });
  });

  it('cada palabra se busca en nombre, apellidos, correo y teléfono', () => {
    const { AND } = buyerFilter('ana  lópez') as { AND: { OR: unknown[] }[] };
    expect(AND).toHaveLength(2);
    expect(AND[1].OR).toContainEqual({ lastName: { contains: 'lópez', mode: 'insensitive' } });
  });

  it('no deja armar consultas enormes', () => {
    expect((buyerFilter('a b c d e f g h') as { AND: unknown[] }).AND).toHaveLength(5);
  });
});
