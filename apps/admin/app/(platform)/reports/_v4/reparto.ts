// Reparto de la venta del periodo (`GET /admin/reports/sales-breakdown`): por evento, recinto y forma de pago.
// Módulo puro, para probarlo con `node --test`.

export type VistaReparto = 'canal' | 'evento' | 'recinto' | 'pago';

export type FilaReparto = {
  clave: string;
  nombre: string;
  /** Segundo renglón: el recinto de un evento. */
  detalle?: string;
  href?: string;
  orders: number;
  /** Centavos enteros. */
  total: number;
};

export type Reparto = Record<Exclude<VistaReparto, 'canal'>, FilaReparto[]>;

const FORMA_DE_PAGO: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  SPEI: 'Transferencia SPEI',
  BANK_TRANSFER: 'Transferencia',
  OXXO: 'OXXO',
  CLIP: 'Terminal Clip',
  PAYPAL: 'PayPal',
  APPLE_PAY: 'Apple Pay',
  GOOGLE_PAY: 'Google Pay',
  LOCAL_PAYMENT: 'Pago local',
  CRYPTO: 'Criptomoneda',
};

export function formaDePago(metodo: string): string {
  return FORMA_DE_PAGO[metodo] ?? 'Otra forma de pago';
}

type Crudo = Record<string, unknown>;

function lista(valor: unknown): Crudo[] {
  return Array.isArray(valor)
    ? valor.filter((v): v is Crudo => typeof v === 'object' && v !== null)
    : [];
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** `null` si la API todavía no tiene esta ruta o contestó otra cosa: la pantalla se queda con el corte por canal. */
export function leerReparto(payload: unknown): Reparto | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Crudo;
  if (!Array.isArray(p.events) || !Array.isArray(p.venues) || !Array.isArray(p.methods))
    return null;
  const base = (f: Crudo) => ({ orders: numero(f.orders), total: numero(f.totalCents) });
  return {
    evento: lista(p.events).map((f, i) => {
      const id = texto(f.id);
      return {
        clave: id ?? `evento-${i}`,
        nombre: texto(f.name) ?? 'Evento sin nombre',
        detalle: texto(f.venueName) ?? undefined,
        href: id ? `/events/${id}` : undefined,
        ...base(f),
      };
    }),
    recinto: lista(p.venues).map((f, i) => ({
      clave: texto(f.id) ?? `recinto-${i}`,
      nombre: texto(f.name) ?? 'Sin recinto',
      ...base(f),
    })),
    pago: lista(p.methods).map((f, i) => {
      const metodo = texto(f.method) ?? '';
      return { clave: metodo || `pago-${i}`, nombre: formaDePago(metodo), ...base(f) };
    }),
  };
}
