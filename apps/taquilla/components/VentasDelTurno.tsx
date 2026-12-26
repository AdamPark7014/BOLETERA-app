'use client';

import { useState } from 'react';
import { Button, Card, CardHeader } from '@boletera/ui';
import { mixedPaymentLabel, salePaymentLabel } from '@boletera/shared';
import { money } from '@/lib/cash';
import { exchangeOrder, voidOrder, type SessionSummary } from '@/lib/pos';
import { ManagerPinDialog } from './ManagerPinDialog';
import styles from './VentasDelTurno.module.scss';

type Venta = SessionSummary['recentSales'][number];

/**
 * Las ventas de este turno para anular o cambiar boletos con PIN, igual que en la app. Es para quien vende pero no busca
 * órdenes (el gerente de recinto): el servidor solo le deja tocar lo que él cobró.
 */
export function VentasDelTurno({
  ventas,
  sinRed,
  onCambio,
  className,
}: {
  ventas: Venta[];
  sinRed: boolean;
  onCambio: () => void;
  className?: string;
}) {
  const [pide, setPide] = useState<{ que: 'ANULAR' | 'CAMBIAR'; venta: Venta } | null>(null);
  const [aviso, setAviso] = useState('');
  if (!ventas.length && !aviso) return null;

  async function confirmar(pin: string) {
    if (!pide) return;
    const { que, venta } = pide;
    // Si falla, el diálogo dice el motivo y sigue abierto.
    if (que === 'ANULAR') {
      await voidOrder(venta.orderId, 'Anulación desde taquilla', pin);
      const forma = mixedPaymentLabel(venta.paymentParts) || salePaymentLabel(venta);
      setAviso(
        `Venta ${venta.publicId} anulada.${venta.total == null ? '' : ` Devuelve ${money(venta.total)} (${forma}).`}`
      );
    } else {
      const r = await exchangeOrder({
        orderId: venta.orderId,
        quantity: venta.quantity,
        paymentMethod: 'CASH',
        managerPin: pin,
      });
      setAviso(
        `Cambio hecho${r.publicId ? `: folio nuevo ${r.publicId}` : ''}. Diferencia ${money(Number(r.delta ?? 0))}.`
      );
    }
    setPide(null);
    window.dispatchEvent(new Event('bt-shift-refresh'));
    onCambio();
  }

  return (
    <Card padding="md" className={className}>
      <CardHeader as="h2" title="Ventas de este turno" />
      {aviso ? (
        <p className={styles.aviso} role="status">
          {aviso}
        </p>
      ) : null}
      <ul className={styles.lista}>
        {ventas.map((v) => (
          <li key={v.orderId}>
            <div className={styles.dato}>
              <strong>{v.eventTitle}</strong>
              <span>
                {new Date(v.createdAt).toLocaleTimeString('es-MX', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hourCycle: 'h23',
                })}{' '}
                · {v.quantity} {v.quantity === 1 ? 'boleto' : 'boletos'} · {salePaymentLabel(v)} ·{' '}
                {v.publicId}
              </span>
            </div>
            <strong className={styles.monto}>{v.total == null ? '—' : money(v.total)}</strong>
            <div className={styles.botones}>
              <Button
                variant="outline"
                disabled={sinRed}
                aria-label={`Cambiar boletos de ${v.publicId}`}
                onClick={() => setPide({ que: 'CAMBIAR', venta: v })}
              >
                Cambiar
              </Button>
              <Button
                variant="outline"
                disabled={sinRed}
                aria-label={`Anular ${v.publicId}`}
                onClick={() => setPide({ que: 'ANULAR', venta: v })}
              >
                Anular
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {sinRed ? <p className={styles.nota}>Sin conexión no se puede anular ni cambiar.</p> : null}

      <ManagerPinDialog
        open={pide != null}
        title={pide?.que === 'CAMBIAR' ? 'Cambio de boletos' : 'Anular venta'}
        detail={
          pide?.que === 'CAMBIAR'
            ? 'Se anula la orden actual y se emite una nueva. La diferencia se cobra o devuelve en efectivo.'
            : `${pide?.venta.publicId ?? ''}${pide?.venta.total == null ? '' : ` · ${money(pide.venta.total)}`}. El importe se descuenta del corte y la operación queda auditada.`
        }
        confirmLabel={pide?.que === 'CAMBIAR' ? 'Realizar cambio' : 'Anular venta'}
        danger={pide?.que === 'ANULAR'}
        onCancel={() => setPide(null)}
        onConfirm={confirmar}
      />
    </Card>
  );
}
