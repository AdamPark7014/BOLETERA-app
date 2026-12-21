import { API_BASE as API } from '@/lib/api';
import { authHeaders } from '@/lib/auth';

/**
 * Cartera del comprador: `GET /orders/mine/wallet` devuelve los boletos que están a su nombre HOY, vengan de una compra,
 * de una transferencia o de la reventa (`/orders/mine` solo trae sus propias órdenes y no ve los recibidos).
 *
 * La respuesta trae además `signingKey` por boleto, que es la credencial de entrada (la usan las apps sin conexión).
 * La web no la necesita: se descarta aquí, antes de que llegue a un estado, a un archivo guardado o a un registro.
 */
export type WalletTicket = {
  id: string;
  code: string;
  status: string;
  section: string | null;
  row: string | null;
  seatNumber: string | null;
  holderName: string | null;
  gate: string | null;
  buyerType: string | null;
};

export type WalletEvent = {
  id: string;
  title: string;
  startsAt: string;
  /** Zona IANA del evento, si la API la manda; sin ella, la hora de México. */
  timezone: string | null;
  venue: string | null;
  status: string | null;
  cancelledAt: string | null;
  tickets: WalletTicket[];
};

type RawWallet = {
  events?: {
    event?: {
      id?: string;
      title?: string;
      startsAt?: string;
      timezone?: string | null;
      venue?: string | null;
      status?: string | null;
      cancelledAt?: string | null;
    };
    tickets?: Partial<Record<keyof WalletTicket, string | null>>[];
  }[];
};

export type WalletResult = { ok: true; events: WalletEvent[] } | { ok: false; status: number };

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

export async function fetchWallet(signal?: AbortSignal): Promise<WalletResult> {
  try {
    const res = await fetch(`${API}/orders/mine/wallet`, {
      headers: authHeaders(),
      cache: 'no-store',
      signal,
    });
    if (!res.ok) return { ok: false, status: res.status };
    const raw = (await res.json()) as RawWallet;
    const events: WalletEvent[] = [];
    for (const group of raw.events ?? []) {
      const ev = group.event;
      if (!ev?.id || !ev.startsAt) continue;
      const tickets: WalletTicket[] = [];
      for (const t of group.tickets ?? []) {
        if (!t.id || !t.code) continue;
        tickets.push({
          id: String(t.id),
          code: String(t.code),
          status: text(t.status) ?? 'SOLD',
          section: text(t.section),
          row: text(t.row),
          seatNumber: text(t.seatNumber),
          holderName: text(t.holderName),
          gate: text(t.gate),
          buyerType: text(t.buyerType),
        });
      }
      events.push({
        id: ev.id,
        title: ev.title ?? 'Evento',
        startsAt: ev.startsAt,
        timezone: text(ev.timezone),
        venue: text(ev.venue),
        status: text(ev.status),
        cancelledAt: text(ev.cancelledAt),
        tickets,
      });
    }
    return { ok: true, events };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** «Sección A · Fila 3 · Asiento 12», o «Entrada general» si no hay lugar numerado. */
export function ticketSeatText(t: Pick<WalletTicket, 'section' | 'row' | 'seatNumber'>): string {
  const parts = [
    t.section,
    t.row ? `Fila ${t.row}` : null,
    t.seatNumber ? `Asiento ${t.seatNumber}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Entrada general';
}
