import { asRecord, readNumber, readString } from './read';

export type HistoryZone = {
  name: string;
  capacity: number;
  sold: number;
  price: number;
  amount: number;
};

export type HistorySale = {
  name: string;
  promoter: string | null;
  period: string | null;
  sold: number;
  amount: number;
};

/** Ventas de un evento que se importó de otra boletera: aquí no hay órdenes ni boletos, solo el cierre. */
export type EventHistory = {
  sold: number;
  amount: number;
  zones: HistoryZone[];
  sales: HistorySale[];
  discounts: string[];
};

const rows = (raw: unknown) => (Array.isArray(raw) ? raw.map(asRecord) : []);

/** `metadata.historial`, que escribe `packages/database/scripts/importar-historial.ts`. */
export function readHistory(metadata: unknown): EventHistory | null {
  const raw = asRecord(asRecord(metadata).historial);
  if (!Array.isArray(raw.zonas) || !Array.isArray(raw.ventas)) return null;
  const sales = rows(raw.ventas);
  return {
    sold: readNumber(raw.vendidos) ?? 0,
    amount: readNumber(raw.importe) ?? 0,
    zones: rows(raw.zonas).map((zone) => ({
      name: readString(zone.zona) ?? 'Zona',
      capacity: readNumber(zone.aforo) ?? 0,
      sold: readNumber(zone.vendidos) ?? 0,
      price: readNumber(zone.precio) ?? 0,
      amount: readNumber(zone.importe) ?? 0,
    })),
    sales: sales.map((sale) => ({
      name: readString(sale.titulo) ?? 'Venta',
      promoter: readString(sale.promotor),
      period: readString(sale.periodo),
      sold: readNumber(sale.vendidos) ?? 0,
      amount: readNumber(sale.importe) ?? 0,
    })),
    discounts: [
      ...new Set(
        sales.flatMap((sale) =>
          Array.isArray(sale.tarifas)
            ? sale.tarifas.filter((name): name is string => typeof name === 'string')
            : []
        )
      ),
    ],
  };
}
