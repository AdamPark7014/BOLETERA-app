import { ofertasPorNombre, precioDeSeccionNueva } from './precios-del-plano';

const secciones = [
  { slug: 'vip', name: 'VIP' },
  { slug: 'balcon', name: 'Balcón' },
  { slug: 'platea-1', name: 'Platea' },
  { slug: 'platea-2', name: 'Platea' },
];
const oferta = (id: string, zone: string, precio = 500, name = zone) => ({
  id,
  zone,
  name,
  precio,
});

describe('precios del plano al publicar', () => {
  it('reconoce las zonas escritas con acento o mayúsculas', () => {
    const pares = ofertasPorNombre(secciones, [oferta('a', 'Vip'), oferta('b', 'BALCÓN')]);
    expect(Object.fromEntries(pares)).toEqual({ vip: 'a', balcon: 'b' });
  });

  it('no adivina: nombre repetido, oferta sin precio o sección que ya tiene la suya', () => {
    expect(ofertasPorNombre(secciones, [oferta('a', 'Platea')]).size).toBe(0);
    expect(ofertasPorNombre(secciones, [oferta('a', 'VIP', 0)]).size).toBe(0);
    expect(ofertasPorNombre(secciones, [oferta('a', 'VIP'), oferta('b', 'vip')]).size).toBe(0);
    expect(
      ofertasPorNombre(secciones, [oferta('a', 'VIP'), oferta('b', 'V.I.P', 9, 'vip')]).size
    ).toBe(0);
  });

  it('una sección sin precio nunca sale más barata ni más cara que lo escrito', () => {
    expect(precioDeSeccionNueva('economy', [650])).toBe(650);
    expect(precioDeSeccionNueva('standard', [1200, 450])).toBe(450);
    expect(precioDeSeccionNueva('premium', [1200, 450])).toBe(1200);
    expect(precioDeSeccionNueva('standard', [0, Number.NaN])).toBeNull();
  });
});
