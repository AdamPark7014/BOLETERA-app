/**
 * Dónde vive en el aparato el intento de cobro comprometido (sin respuesta o con la terminal ya cobrada), para que
 * sobreviva a recargar o a salir de la venta, y para que el corte no cierre con un cobro sin resolver (24-12-2026).
 */
import { leerIntentoGuardado, type IntentoDeVenta } from './sale-attempt';

export const INTENTO_KEY = 'bt.taquilla.intento.v1';

export function leerIntentoDelAparato(): IntentoDeVenta | null {
  try {
    return leerIntentoGuardado(window.localStorage.getItem(INTENTO_KEY));
  } catch {
    return null;
  }
}

export function guardarIntentoEnAparato(i: IntentoDeVenta): void {
  try {
    window.localStorage.setItem(INTENTO_KEY, JSON.stringify(i));
  } catch {
    /* sin almacenamiento: queda en memoria en la venta */
  }
}

/**
 * Borra el intento guardado solo si es el de esta clave: con dos pestañas abiertas, una no borra el cobro comprometido
 * de la otra al terminar su venta (24-12, tercera revisión).
 */
export function borrarIntentoDelAparato(clientSaleId: string | null): void {
  try {
    const actual = leerIntentoGuardado(window.localStorage.getItem(INTENTO_KEY));
    if (!actual || clientSaleId === null || actual.clientSaleId === clientSaleId) {
      window.localStorage.removeItem(INTENTO_KEY);
    }
  } catch {
    /* sin almacenamiento */
  }
}
