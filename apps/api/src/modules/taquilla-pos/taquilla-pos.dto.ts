import type { VentaPendiente } from './pendientes';

export type InitTerminalDto = {
  organizationId: string;
  locationName: string;
  terminalName: string;
  hardwareConfig?: Record<string, string>;
};

export type StartSessionDto = {
  terminalId: string;
  cashierId: string;
  openingCash?: number;
};

export type PosPaymentPart = {
  method: 'CASH' | 'CARD' | 'COMP';
  amount: number;
};

export type CheckoutDataDto = {
  eventId: string;
  offerId: string;
  quantity?: number;
  seatIds?: string[];
  paymentMethod: 'CASH' | 'CARD' | 'CHECK' | 'COMP';
  discountCode?: string;
  discountPercent?: number;
  cashierId?: string;
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  isComp?: boolean;
  compReason?: string;
  managerPin?: string;
  clientSaleId?: string;
  /** Ventas que esta caja mandó y no supo en qué quedaron: se aclaran antes de cobrar esta (`ventas-anteriores.ts`). */
  ventasSinRespuesta?: string[];
  holdIds?: string[];
  paymentParts?: PosPaymentPart[];
  /**
   * Pago mixto que todavía no se reparte: lo manda el ensayo de las cajas, que no sabe cuánto irá en efectivo. Si vienen
   * `paymentParts`, mandan las partes: mixto solo si dos llevan dinero; con una, se cobra en su forma.
   */
  mixed?: boolean;
  cashReceived?: number;
  changeGiven?: number;
  /**
   * Total que el cajero vio y confirmó en pantalla (OPCIONAL, nunca obligatorio). Si el total real es MAYOR, la venta no
   * se cobra: 409 `ORDER_TOTAL_CHANGED` con el total nuevo (`expectedTotal`, `total`, `currency`) para que lo confirme y
   * reenvíe. Uno menor o igual no pide confirmación. En pago mixto, el total completo (la suma de las partes).
   */
  expectedTotal?: number;
  /**
   * El total que devolvió `POST /taquilla/checkout/ensayo` y que ya se le dio a la terminal. Si la orden saldría con
   * otro, mayor O menor, no se vende: 409 `ORDER_TOTAL_CHANGED`. Sin él, todo como antes.
   */
  totalEnsayado?: number;
  /** La caja registra lo que devuelve: lo cobrado sin boletos cuenta en su corte hasta que lo registre. */
  registraDevoluciones?: boolean;
  /** Boletos de la venta con tipo de comprador (Niño, INAPAM…); el resto es general. */
  buyerTypes?: PosBuyerTypeLine[];
};

export type PosBuyerTypeLine = { buyerTypeId: string; quantity: number };

export type QuickCheckoutDto = {
  terminalId: string;
  sessionId: string;
  checkoutData: CheckoutDataDto;
};

export type CreateHoldDto = {
  terminalId: string;
  sessionId: string;
  eventId: string;
  offerId?: string;
  seatIds?: string[];
  quantity?: number;
  cashierId?: string;
  /**
   * Apartados que esta caja reemplaza al volver a apartar sola con el cobro abierto: conservan su reloj de 45 min.
   * Solo lo mandan las apps; la caja web no vuelve a apartar sola (un apartado vencido lo elige otra vez la cajera).
   */
  heredaDe?: string[];
};

export type ReleaseHoldsDto = {
  holdIds: string[];
  /** El que escribe la persona en el plano. Sin él solo se sueltan lugares de la venta en curso de esta caja. */
  reason?: string;
};

export type ProcessPaymentDto = {
  orderId: string;
  paymentData: {
    method: 'CASH' | 'CARD' | 'CHECK';
    amount: number;
    cardDetails?: { lastFour: string; brand: string };
  };
};

export type OfflineTransactionDto = {
  checkoutData: unknown;
  sessionId: string;
  clientSaleId?: string;
};

export type SyncOfflineDto = {
  transactions: OfflineTransactionDto[];
};

export type EndSessionDto = {
  sessionId: string;
  cashierId: string;
  closingCashCounted?: number;
  managerPin?: string;
  /** Ventas sin red que la caja aún no tiene registradas: piden PIN de gerente y `motivo`. */
  pendientes?: VentaPendiente[];
  motivo?: string;
  /** La caja no pudo leer su lista: se cierra con PIN de gerente y motivo, y queda dicho. */
  sinLeer?: boolean;
};

export type VoidOrderDto = {
  orderId: string;
  sessionId?: string;
  cashierId?: string;
  reason?: string;
  managerPin?: string;
};

export type WillcallLookupDto = {
  /** Vacío = lo que falta entregar de las próximas funciones. */
  q?: string;
  organizationId?: string;
};

export type WillcallFulfillDto = {
  orderId: string;
  cashierId: string;
  terminalId?: string;
};

export type ExchangeDto = {
  orderId: string;
  sessionId: string;
  terminalId: string;
  cashierId: string;
  newOfferId?: string;
  newSeatIds?: string[];
  quantity?: number;
  paymentMethod: 'CASH' | 'CARD';
  managerPin?: string;
  cashReceived?: number;
};

export type CashDropDto = {
  sessionId: string;
  amount: number;
  note?: string;
  cashierId: string;
  managerPin: string;
};

export type ManagerPinDto = {
  organizationId: string;
  pin: string;
  currentPin?: string;
};

/** Revisión con supervisor de un cobro sin cerrar (24-12-2026). Los montos solo se registran: nada se cobra. */
export type SaleReviewDto = {
  terminalId: string;
  clientSaleId: string;
  managerPin: string;
  cashToRefund?: number;
  cardToRefund?: number;
  sessionId?: string;
  registraDevoluciones?: boolean;
};

export type VerifyPinDto = {
  organizationId: string;
  pin: string;
};

export type HandoffDto = {
  sessionId: string;
  fromCashierId: string;
  toCashierId: string;
  openingCash?: number;
  closingCashCounted?: number;
  managerPin?: string;
};

/** Cerrar desde el panel una caja que quedó abierta: `POST /taquilla/sessions/:sessionId/close`. */
export type CloseOpenSessionDto = {
  /** El efectivo que se contó en el cajón: sin contarlo no se cierra. */
  closingCashCounted: number;
  motivo: string;
  /** Solo si la diferencia pasa el tope de la organización o hay devoluciones sin registrar. */
  managerPin?: string;
  organizationId?: string;
};

/** «Ya la atendí» de una venta sin registrar (panel). */
export type AttendPendingDto = {
  organizationId?: string;
  nota?: string;
};

/** La caja devuelve el dinero o anula una venta sin red: `POST /taquilla/pendientes/resolver`. */
export type ResolvePendingDto = {
  terminalId: string;
  clientSaleId: string;
  managerPin?: string;
  motivo?: string;
  sessionId?: string;
  total?: number;
  forma?: string;
  detalle?: string;
};
