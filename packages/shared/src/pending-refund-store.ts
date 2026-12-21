/**
 * Devoluciones pendientes de la taquilla (21-12-2026): «Devuelve $X al cliente» no se cierra hasta que el cajero toca
 * «Ya lo devolví», aunque cierre la pestaña o la app. La lógica es pura sobre un almacén de texto (localStorage en la
 * web, SharedPreferences en Android) para probarla igual en todas partes.
 */
import type { PendingRefund } from './checkout-conflict';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PENDING_REFUNDS_KEY = 'bt:pos:pending-refunds:v1';

function isRefund(value: unknown): value is PendingRefund {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.amount === 'number' &&
    Number.isFinite(r.amount) &&
    r.amount > 0 &&
    typeof r.cash === 'number' &&
    typeof r.card === 'number' &&
    typeof r.createdAt === 'string'
  );
}

/** Lo guardado, de la más vieja a la más nueva. Un dato dañado se ignora (nunca rompe la pantalla). */
export function readPendingRefunds(store: KeyValueStore): PendingRefund[] {
  let raw: string | null = null;
  try {
    raw = store.getItem(PENDING_REFUNDS_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRefund).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

function write(store: KeyValueStore, list: PendingRefund[]): PendingRefund[] {
  store.setItem(PENDING_REFUNDS_KEY, JSON.stringify(list));
  return list;
}

/** Agrega la devolución; si ya estaba (mismo folio o id) se queda la primera: no se debe dos veces. */
export function addPendingRefund(store: KeyValueStore, refund: PendingRefund): PendingRefund[] {
  const current = readPendingRefunds(store);
  if (current.some((r) => r.id === refund.id)) return current;
  return write(store, [...current, refund]);
}

/** «Ya lo devolví»: quita solo esa devolución. */
export function resolvePendingRefund(store: KeyValueStore, id: string): PendingRefund[] {
  const current = readPendingRefunds(store);
  const next = current.filter((r) => r.id !== id);
  return next.length === current.length ? current : write(store, next);
}
