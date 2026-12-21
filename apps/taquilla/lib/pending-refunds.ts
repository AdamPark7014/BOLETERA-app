/**
 * Devoluciones pendientes en la web (21-12-2026). La lógica es la de `@boletera/shared` (`pending-refund-store`) sobre
 * `localStorage`: «Devuelve $X al cliente» sobrevive a recargar y a cerrar la pestaña hasta que el cajero toca
 * «Ya lo devolví». Este archivo solo la conecta al navegador: avisa a esta pestaña (evento propio) y a las demás
 * (evento `storage`), y si el navegador no deja escribir en `localStorage` guarda en memoria para no perder el aviso.
 */
import {
  PENDING_REFUNDS_KEY,
  addPendingRefund,
  readPendingRefunds,
  resolvePendingRefund,
  type KeyValueStore,
  type PendingRefund,
} from '@boletera/shared';

/** Cambió la lista en esta pestaña (el evento `storage` solo llega a las otras). */
export const PENDING_REFUNDS_EVENT = 'bt-pending-refunds';

const EMPTY: PendingRefund[] = [];

/** Lo que no cupo en `localStorage` (modo privado, cuota llena): vale mientras la pestaña siga abierta. */
const memory = new Map<string, string>();

const store: KeyValueStore = {
  getItem(key) {
    if (memory.has(key)) return memory.get(key) ?? null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
    }
  },
};

function announce() {
  window.dispatchEvent(new Event(PENDING_REFUNDS_EVENT));
}

/** Guarda la devolución y avisa a la pantalla. Si ya estaba (mismo folio), no se duplica. */
export function addRefund(refund: PendingRefund): PendingRefund[] {
  const list = addPendingRefund(store, refund);
  announce();
  return list;
}

/** «Ya lo devolví». */
export function resolveRefund(id: string): PendingRefund[] {
  const list = resolvePendingRefund(store, id);
  announce();
  return list;
}

// useSyncExternalStore: el snapshot debe ser la misma referencia mientras el texto guardado no cambie.
let lastRaw: string | null | undefined;
let lastList: PendingRefund[] = EMPTY;

export function getPendingRefundsSnapshot(): PendingRefund[] {
  if (typeof window === 'undefined') return EMPTY;
  const raw = store.getItem(PENDING_REFUNDS_KEY);
  if (raw === lastRaw) return lastList;
  lastRaw = raw;
  const list = readPendingRefunds({ getItem: () => raw, setItem: () => undefined });
  lastList = list.length ? list : EMPTY;
  return lastList;
}

export function getPendingRefundsServerSnapshot(): PendingRefund[] {
  return EMPTY;
}

export function subscribePendingRefunds(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    // `key` es null cuando alguien vacía todo el almacén.
    if (e.key === null || e.key === PENDING_REFUNDS_KEY) onChange();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(PENDING_REFUNDS_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(PENDING_REFUNDS_EVENT, onChange);
  };
}
