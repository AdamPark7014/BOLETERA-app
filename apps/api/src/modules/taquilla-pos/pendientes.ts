/**
 * Ventas sin red que la caja todavía no tiene registradas en el servidor, al cerrar el corte (25-12-2026). La caja no queda
 * atrapada: cierra con PIN de gerente y motivo; el corte queda marcado y administración las ve hasta que se registren o
 * alguien las atienda. Llegan del navegador de la caja: aquí se recortan y se descarta lo que no sirva.
 */
export const CIERRE_CON_PENDIENTES = 'POS_SHIFT_CLOSED_WITH_PENDING';
/** El corte se cerró con ventas que el servidor tiene sin registrar, sin devolver o sin cobro. */
export const CORTE_CON_VENTAS_SIN_CERRAR = 'POS_SHIFT_CLOSED_WITH_UNSETTLED';
export const VENTA_ATENDIDA = 'POS_PENDING_SALE_ATTENDED';
/** Entidad de la bitácora de una venta sin red ya resuelta (atendida en el panel o en la caja). */
export const VENTA_PENDIENTE = 'PosPendingSale';
/** La caja está subiendo esa venta ahora mismo: mientras tanto no se da por devuelta. Se borra al terminar. */
export const VENTA_SUBIENDO = 'POS_PENDING_SALE_SYNCING';
/** Una subida que no terminó (el servidor se reinició a medias) deja de estorbar pasado esto. */
export const SUBIDA_VIVE_MS = 5 * 60_000;
/** Un gerente registró las devoluciones que una caja anotó sin conexión. */
export const DEVOLUCION_REGISTRADA = 'POS_REFUND_REGISTERED';
/** El corte se cerró con PIN de gerente y devoluciones que el gerente todavía no registra. */
export const CIERRE_CON_DEVOLUCIONES_SIN_REGISTRAR = 'POS_SHIFT_CLOSED_WITH_UNREGISTERED_REFUNDS';
/** Alguien con permiso cerró desde el panel una caja que quedó abierta. */
export const CIERRE_DESDE_PANEL = 'POS_SHIFT_CLOSED_FROM_PANEL';
/** La caja quiso subir una venta que ya se resolvió: no se registra y la caja la saca de su lista. */
export const VENTA_YA_RESUELTA = 'SALE_ALREADY_RESOLVED';

/** Tope de ventas por corte. */
const MAXIMO = 200;

export type VentaPendiente = {
  clientSaleId: string;
  total: number;
  forma: 'CASH' | 'CARD' | 'MIXED';
  creada: string;
  cliente?: string;
  detalle?: string;
  razon?: string;
  /** Quién la vendió (la caja la guarda aunque el turno que cierra sea de otra persona). */
  vendedorId?: string;
};

const texto = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

export function ventasPendientes(crudo: unknown): VentaPendiente[] {
  if (!Array.isArray(crudo)) return [];
  const vistas = new Map<string, VentaPendiente>();
  for (const fila of crudo.slice(0, MAXIMO)) {
    const v = (fila && typeof fila === 'object' ? fila : {}) as Record<string, unknown>;
    const clientSaleId = texto(v.clientSaleId, 80);
    if (!clientSaleId) continue;
    const total = Number(v.total);
    const forma = v.forma === 'CARD' || v.forma === 'MIXED' ? v.forma : 'CASH';
    const cliente = texto(v.cliente, 120);
    const detalle = texto(v.detalle, 300);
    const razon = texto(v.razon, 300);
    const vendedorId = texto(v.vendedorId, 80);
    vistas.set(clientSaleId, {
      clientSaleId,
      total: Number.isFinite(total) && total > 0 ? Math.round(total * 100) / 100 : 0,
      forma,
      creada: texto(v.creada, 40) ?? '',
      ...(cliente ? { cliente } : {}),
      ...(detalle ? { detalle } : {}),
      ...(razon ? { razon } : {}),
      ...(vendedorId ? { vendedorId } : {}),
    });
  }
  return [...vistas.values()];
}
