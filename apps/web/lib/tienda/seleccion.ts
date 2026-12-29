// Qué lleva elegido «Elegir lugares». Sin imports: se prueba con node --test.
// La pantalla abre vacía: ni zona, ni boletos, ni total, salvo que la persona ya venga con una zona (desde la ficha o
// con `?zone=` en el enlace).

export const BOLETOS_SUGERIDOS = 2;
export const BOLETOS_MAXIMOS = 8;

/** Cuántos boletos se pueden pedir de una zona: el tope por compra o los que queden. */
export function topeDeBoletos(libres: number | null | undefined): number {
  return libres == null ? BOLETOS_MAXIMOS : Math.max(1, Math.min(BOLETOS_MAXIMOS, libres));
}

export type ModoDeCompra = 'map' | 'best' | 'ga';

export function cantidadInicial(zonaPedida: string | null | undefined): number {
  return zonaPedida ? BOLETOS_SUGERIDOS : 0;
}

/** Al elegir zona se proponen dos boletos; si ya había una cantidad, se respeta. */
export function cantidadAlElegirZona(actual: number): number {
  return actual > 0 ? actual : BOLETOS_SUGERIDOS;
}

export function haySeleccion(p: {
  modo: ModoDeCompra;
  asientos: number;
  hayZona: boolean;
  cantidad: number;
}): boolean {
  return p.modo === 'map' ? p.asientos > 0 : p.hayZona && p.cantidad > 0;
}

/** Texto del botón para seguir: dice qué falta antes de poder pagar. */
export function textoContinuar(p: {
  apartando: boolean;
  avisoSinJuntos: boolean;
  modo: ModoDeCompra;
  asientos: number;
  hayZona: boolean;
  cantidad: number;
  calculando: boolean;
  /** Se cambió la cantidad y todavía se piden los lugares. */
  buscando?: boolean;
}): string {
  if (p.apartando) return 'Apartando…';
  if (p.avisoSinJuntos) return 'Revisa el aviso';
  if (p.buscando) return 'Buscando lugares…';
  if (p.modo === 'map') {
    if (p.asientos < 1) return 'Elige tus asientos';
  } else if (!p.hayZona) {
    return 'Elige una zona';
  } else if (p.cantidad < 1) {
    return 'Elige cuántos boletos';
  }
  return p.calculando ? 'Calculando…' : 'Continuar al pago';
}
