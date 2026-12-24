// Cuándo sale la barra fija «Elegir lugares» de la ficha. Sin imports: se prueba con node --test.

/** Franja de arriba que tapa el encabezado: un botón debajo de ella ya no se ve. */
export const ALTO_ENCABEZADO = 72;

/**
 * Margen del observador del botón principal: se alarga hacia abajo «sin fin», así el botón que todavía no se alcanza
 * cuenta como presente y solo deja de estarlo cuando ya quedó arriba. Antes, en el teléfono, donde abre bajo el
 * pliegue, la barra salía desde el primer momento, tapando fecha y recinto con un segundo botón igual.
 */
export const MARGEN_BOTON = `-${ALTO_ENCABEZADO}px 0px 100000px 0px`;

export function botonQuedoArriba(entrada: {
  isIntersecting: boolean;
  intersectionRatio: number;
}): boolean {
  return !entrada.isIntersecting || entrada.intersectionRatio < 0.4;
}

/** La barra solo entra cuando no queda a la vista ningún otro sitio con la acción, y se va al llegar al pie. */
export function barraDeCompraVisible(p: {
  botonAtras: boolean;
  otroBotonALaVista: boolean;
  pieALaVista: boolean;
}): boolean {
  return p.botonAtras && !p.otroBotonALaVista && !p.pieALaVista;
}
