'use client';

import { formatMoney, type BuyerTypeLine } from '@/lib/pricing';
import styles from './buyer-types.module.scss';

export type PublicBuyerType = {
  id: string;
  name: string;
  discountPercent: number;
  /** Vacío = todas las zonas. */
  offerIds: string[];
  maxPerOrder: number | null;
  requiresGeneral: boolean;
  doorNote: string | null;
};

export type PickerLine = {
  offerId: string;
  /** Nombre visible de la zona. */
  zoneName: string;
  quantity: number;
  /** Precio final por tipo en esta zona, del API (`offers[].buyerTypePrices`). */
  prices: Record<string, number>;
};

export function appliesTo(type: PublicBuyerType, offerId: string): boolean {
  return type.offerIds.length === 0 || type.offerIds.includes(offerId);
}

/** Total pedido de un tipo en toda la compra (para su máximo por compra). */
function typeTotal(lines: BuyerTypeLine[], typeId: string): number {
  return lines.filter((l) => l.buyerTypeId === typeId).reduce((a, l) => a + l.quantity, 0);
}

/**
 * «¿Quiénes van?»: cuántos boletos de cada zona van con descuento por tipo. El resto es general.
 * Los límites de aquí son solo comodidad; quien decide es el servidor (la cotización y la orden
 * devuelven el mismo 400 con su mensaje, que se muestra en `error`).
 */
export function BuyerTypePicker({
  lines,
  types,
  value,
  onChange,
  error,
  disabled,
}: {
  lines: PickerLine[];
  types: PublicBuyerType[];
  value: BuyerTypeLine[];
  onChange: (next: BuyerTypeLine[]) => void;
  error: string | null;
  disabled?: boolean;
}) {
  const visible = lines.filter((l) => types.some((t) => appliesTo(t, l.offerId)));
  if (!visible.length) return null;

  const qty = (offerId: string, typeId: string) =>
    value.find((v) => v.offerId === offerId && v.buyerTypeId === typeId)?.quantity ?? 0;

  function set(offerId: string, typeId: string, quantity: number) {
    const rest = value.filter((v) => !(v.offerId === offerId && v.buyerTypeId === typeId));
    onChange(quantity > 0 ? [...rest, { offerId, buyerTypeId: typeId, quantity }] : rest);
  }

  const needsGeneral = types.filter(
    (t) => t.requiresGeneral && value.some((v) => v.buyerTypeId === t.id && v.quantity > 0)
  );

  return (
    <section className={styles.picker} aria-labelledby="tipos-title">
      <h2 className={styles.title} id="tipos-title">
        ¿Quiénes van?
      </h2>
      <p className={styles.help}>
        Elige cuántos boletos van con descuento. Los demás son generales.
      </p>
      {visible.map((line) => {
        const typed = types
          .filter((t) => appliesTo(t, line.offerId))
          .reduce((a, t) => a + qty(line.offerId, t.id), 0);
        const general = line.quantity - typed;
        return (
          <div key={line.offerId} className={styles.zone}>
            {visible.length > 1 || lines.length > 1 ? (
              <p className={styles.zoneName}>{line.zoneName}</p>
            ) : null}
            <div className={styles.row}>
              <span className={styles.rowCopy}>
                <strong>General</strong>
              </span>
              <span className={styles.count} aria-live="polite">
                {general}
              </span>
            </div>
            {types
              .filter((t) => appliesTo(t, line.offerId))
              .map((t) => {
                const n = qty(line.offerId, t.id);
                const maxHere = n + Math.max(general, 0);
                const maxType =
                  t.maxPerOrder != null ? t.maxPerOrder - typeTotal(value, t.id) + n : Infinity;
                const canAdd = !disabled && n < Math.min(maxHere, maxType);
                const price = line.prices[t.id];
                return (
                  <div key={t.id} className={styles.row}>
                    <span className={styles.rowCopy}>
                      <strong>{t.name}</strong>
                      <span className={styles.meta}>
                        −{t.discountPercent}%{price != null ? ` · ${formatMoney(price)} c/u` : ''}
                        {t.maxPerOrder != null ? ` · máx. ${t.maxPerOrder}` : ''}
                      </span>
                      {t.doorNote ? (
                        <span className={styles.door}>En la puerta: {t.doorNote}</span>
                      ) : null}
                    </span>
                    <span className={styles.stepper} role="group" aria-label={`Boletos ${t.name}`}>
                      <button
                        type="button"
                        onClick={() => set(line.offerId, t.id, n - 1)}
                        disabled={disabled || n <= 0}
                        aria-label={`Quitar un boleto ${t.name}`}
                      >
                        −
                      </button>
                      <span aria-live="polite">{n}</span>
                      <button
                        type="button"
                        onClick={() => set(line.offerId, t.id, n + 1)}
                        disabled={!canAdd}
                        aria-label={`Agregar un boleto ${t.name}`}
                      >
                        +
                      </button>
                    </span>
                  </div>
                );
              })}
          </div>
        );
      })}
      {needsGeneral.length && !error ? (
        <p className={styles.help}>
          {needsGeneral.map((t) => t.name).join(' y ')}: con al menos un boleto general en la
          compra.
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
