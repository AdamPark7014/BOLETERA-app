/**
 * «Mejores lugares»: el servidor busca lugares contiguos y, si no los hay, entrega los más cercanos y lo dice con
 * `together: false`. Eso se avisa ANTES de pagar: quien compra para ir en grupo decide si sirve o busca otra zona.
 */

export type ModoCompra = 'map' | 'best' | 'ga';

export const AVISO_SIN_JUNTOS = 'No hay lugares juntos. Estos son los más cercanos.';

/**
 * Solo aplica al «mejor lugar»: en el mapa el comprador eligió cada butaca y en zona general no hay butacas.
 * Con un solo boleto «juntos» no significa nada. Si el servidor no dice nada (`undefined`), no se inventa el aviso.
 */
export function pedirAvisoSinJuntos(
  together: boolean | undefined,
  cantidad: number,
  modo: ModoCompra
): boolean {
  return modo === 'best' && together === false && cantidad > 1;
}
