/** Tipos compartidos por la pantalla de venta y sus piezas v5. */

export type PayMethod = 'CASH' | 'CARD' | 'COMP' | 'MIXED';

export type Etapa = 'EVENT' | 'ZONE' | 'TICKETS' | 'TENDER' | 'DONE';

/** Tipo de comprador del evento (INAPAM, Niño…): descuento sobre el precio de la zona. */
export type PosBuyerType = {
  id: string;
  name: string;
  discountPercent: number;
  /** Vacío = todas las zonas. */
  offerIds: string[];
  maxPerOrder: number | null;
  requiresGeneral: boolean;
  doorNote: string | null;
};
