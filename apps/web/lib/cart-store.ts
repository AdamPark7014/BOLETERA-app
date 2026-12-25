'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type CartOfferLine = {
  offerId: string;
  offerName?: string;
  holdIds: string[];
  seatLabels?: string[];
  quantity: number;
  lineTotal?: number;
};

export type CartItem = {
  eventId: string;
  eventTitle: string;
  slug?: string;
  startsAt?: string;
  /** Zona IANA del evento al apartar; los carritos guardados antes no la traen y se leen en la hora de México. */
  timezone?: string;
  venueName?: string;
  venueCity?: string;
  /**
   * Foto del evento al apartar. Opcional: los carritos guardados antes de este campo no la traen y la pantalla del
   * carrito la pide a la ficha pública, como antes.
   */
  image?: string | null;
  expiresAt: string;
  seatCount: number;
  currency?: string;
  lines: CartOfferLine[];
  /** @deprecated use lines — kept for older persisted carts */
  holdIds?: string[];
  offerId?: string;
  seatLabels?: string[];
  lineTotal?: number;
};

type CartState = {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  removeAt: (index: number) => void;
  /** Quita un asiento (su apartado) de un evento; si era el último, quita el evento. */
  removeSeat: (eventId: string, holdId: string) => void;
  /** El vencimiento que dice el servidor (se consultó o se renovó el apartado). */
  setExpiry: (eventId: string, expiresAt: string) => void;
  clear: () => void;
};

export function normalizeCartItem(item: CartItem): CartItem {
  if (item.lines?.length) {
    const seatCount = item.lines.reduce((s, l) => s + (l.quantity || l.holdIds.length), 0);
    return { ...item, seatCount, holdIds: item.lines.flatMap((l) => l.holdIds) };
  }
  if (item.holdIds?.length && item.offerId) {
    return {
      ...item,
      lines: [
        {
          offerId: item.offerId,
          holdIds: item.holdIds,
          seatLabels: item.seatLabels,
          quantity: item.holdIds.length,
          lineTotal: item.lineTotal,
        },
      ],
      seatCount: item.holdIds.length,
    };
  }
  return { ...item, lines: item.lines ?? [], seatCount: item.seatCount ?? 0 };
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      addItem: (item) =>
        set((s) => ({
          items: [...s.items.filter((i) => i.eventId !== item.eventId), normalizeCartItem(item)],
        })),
      removeAt: (index) => set((s) => ({ items: s.items.filter((_, i) => i !== index) })),
      removeSeat: (eventId, holdId) =>
        set((s) => ({
          items: s.items.flatMap((raw) => {
            if (raw.eventId !== eventId) return [raw];
            const item = normalizeCartItem(raw);
            const lines = item.lines.flatMap((line) => {
              const at = line.holdIds.indexOf(holdId);
              if (at < 0) return [line];
              const count = line.quantity || line.holdIds.length;
              if (count <= 1) return [];
              return [
                {
                  ...line,
                  holdIds: line.holdIds.filter((_, i) => i !== at),
                  seatLabels: line.seatLabels?.filter((_, i) => i !== at),
                  quantity: count - 1,
                  // Todos los asientos de una línea son de la misma zona: mismo precio cada uno.
                  lineTotal:
                    line.lineTotal != null ? (line.lineTotal / count) * (count - 1) : undefined,
                },
              ];
            });
            return lines.length
              ? [normalizeCartItem({ ...item, lines, holdIds: undefined, seatLabels: undefined })]
              : [];
          }),
        })),
      setExpiry: (eventId, expiresAt) =>
        set((s) => ({
          items: s.items.map((i) => (i.eventId === eventId ? { ...i, expiresAt } : i)),
        })),
      clear: () => set({ items: [] }),
    }),
    { name: 'boletera-cart' }
  )
);

// Una sola implementación del reloj: `lib/payment-window` la comparte con el
// contador de la reserva y con la ventana de pago diferido (OXXO/SPEI).
export { secondsUntil } from './payment-window';
