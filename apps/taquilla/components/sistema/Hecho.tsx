'use client';

import { useEffect, useRef } from 'react';
import { Glifo } from '@boletera/ui/src/sistema';
import { formatTicketAmount } from '@boletera/ui';
import { paymentLabel, PrintableReceipt } from '@/components/PrintableReceipt';
import { Avisos, Partes, Pasos, PildoraCaja, type Caja } from './comunes';
import type { ModeloVenta } from './modelo';

/** Paso 4: la venta quedó. El cambio en grande, el recibo con su envío, imprimir y la siguiente. */
export function Hecho({ m, caja }: { m: ModeloVenta; caja: Caja }) {
  // Un doble toque al confirmar no debe empezar otra venta.
  const desde = useRef(Date.now());
  useEffect(() => {
    desde.current = Date.now();
  }, []);
  const r = m.recibo;
  const cambio = r?.changeGiven ?? 0;

  return (
    <>
      <header className="cab">
        <div className="tx">
          <h1>Listo</h1>
          {/* El reparto de un mixto va en el recibo: aquí partía la cabecera en una columna de una palabra. */}
          <p>
            {r ? (
              <Partes de={[r.receiptNumber, paymentLabel(r).split(' · ')[0]]} />
            ) : (
              (m.folio ?? 'Venta registrada')
            )}
          </p>
        </div>
        <Pasos paso={4} />
        <div className="acc">
          <PildoraCaja caja={caja} />
        </div>
      </header>
      <Avisos m={m} />
      <div className="hecho">
        <p className="cambio">
          {cambio > 0 ? (
            <>
              <span>Cambio a entregar</span>
              <b>{formatTicketAmount(cambio)}</b>
            </>
          ) : (
            <>
              <Glifo nombre="check-circle" peso="fill" tam={32} />
              <span>Cobrado</span>
              {r ? <b>{formatTicketAmount(r.total)}</b> : null}
            </>
          )}
          {r ? (
            <em>
              {cambio > 0 ? `Total ${formatTicketAmount(r.total)}` : 'Sin cambio que entregar'}
            </em>
          ) : null}
        </p>
        <section className="card recibo-v">
          {r ? (
            <PrintableReceipt
              receipt={r}
              onClose={m.onNueva}
              buyer={m.compradorRecibo}
              hideActions
            />
          ) : (
            <p className="sub">
              Si fue sin red, el folio dirá «En cola» hasta que vuelva la conexión.
            </p>
          )}
        </section>
        <div className="pie-final">
          {m.toast ? (
            <p className="toast-f" role="status">
              {m.toast}
            </p>
          ) : null}
          {r ? (
            <button type="button" className="btn lin final" onClick={m.onImprimir}>
              Imprimir
            </button>
          ) : null}
          <button
            type="button"
            className="btn pri final"
            data-newsale=""
            onClick={() => {
              if (Date.now() - desde.current < 600) return;
              m.onNueva();
            }}
          >
            Nueva venta
          </button>
        </div>
      </div>
    </>
  );
}
