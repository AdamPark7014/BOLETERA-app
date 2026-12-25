'use client';

import { useEffect, useState } from 'react';
import { money } from '@/lib/cash';
import {
  QUEUE_EVENT,
  confirmAndSend,
  listQueue,
  resolveQueued,
  retryNow,
  type ManualResult,
  type QueuedSale,
} from '@/lib/offline-queue';
import { getCashierId } from '@/lib/pos';
import { conflictoDeFila, consejoDeFila, preguntaDeResolver } from '@/lib/queue-advice';
import {
  clienteDePayload,
  detalleDeVenta,
  esDeOtroCajero,
  estadoDeVenta,
  hora24,
  montoDeVenta,
  motivoEnPalabras,
  type EstadoDeVenta,
} from '@/lib/queue-review';
import styles from './PorRevisar.module.scss';

/**
 * La cola de ventas sin red de ESTA caja (vive en el equipo, no en el usuario), al día. `ventas` es `null` mientras no se
 * lee; `error` si no se pudo leer: «no sé» no es «vacía».
 */
export function useVentasEnCola() {
  const [ventas, setVentas] = useState<QueuedSale[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    const leer = () =>
      listQueue()
        .then((todas) => {
          if (!vivo) return;
          setVentas(todas);
          setError(false);
        })
        .catch(() => {
          if (vivo) setError(true);
        });
    void leer();
    window.addEventListener(QUEUE_EVENT, leer);
    const cada = window.setInterval(leer, 5000);
    return () => {
      vivo = false;
      window.removeEventListener(QUEUE_EVENT, leer);
      window.clearInterval(cada);
    };
  }, []);

  return { ventas, error };
}

const ORDEN: Record<EstadoDeVenta, number> = { POR_REVISAR: 0, EN_PROCESO: 1, EN_CAMINO: 2 };
const ESTADO: Record<EstadoDeVenta, string> = {
  POR_REVISAR: 'Por revisar',
  EN_PROCESO: 'En proceso',
  EN_CAMINO: 'Por enviar',
};

const SIGUE_GUARDADA = 'La venta sigue guardada en esta caja.';

function avisoDe(resultado: ManualResult): string {
  switch (resultado) {
    case 'SUBIDA':
      return 'La venta subió. Ya puedes imprimir los boletos desde Buscar.';
    case 'RECHAZADA':
      return `El servidor no la aceptó. ${SIGUE_GUARDADA}`;
    case 'EN_PROCESO':
      return 'El servidor la está procesando. Se revisa sola.';
    case 'WAIT':
      return 'Espera unos segundos antes de reintentar.';
    case 'BUSY':
      return 'Esa venta ya se está enviando.';
    default:
      return `Sin respuesta del servidor. ${SIGUE_GUARDADA}`;
  }
}

export function PorRevisar({ ventas }: { ventas: QueuedSale[] }) {
  const [aviso, setAviso] = useState<string | null>(null);
  if (!ventas.length && !aviso) return null;
  const orden = [...ventas].sort((a, b) => ORDEN[estadoDeVenta(a)] - ORDEN[estadoDeVenta(b)]);

  return (
    <section id="por-revisar" className={styles.seccion} aria-labelledby="por-revisar-titulo">
      <h2 id="por-revisar-titulo" className={styles.titulo}>
        Por revisar
        <span className={styles.cuenta}>{ventas.length}</span>
      </h2>
      {ventas.length ? (
        <p className={styles.ayuda}>
          Ventas sin red que aún no están registradas. No imprimas ni entregues boletos hasta que
          suban.
        </p>
      ) : null}
      {aviso ? (
        <p className={styles.aviso} role="status">
          {aviso}
        </p>
      ) : null}
      <ul className={styles.lista}>
        {orden.map((v) => (
          <Venta key={v.id} venta={v} avisar={setAviso} />
        ))}
      </ul>
    </section>
  );
}

function Venta({ venta, avisar }: { venta: QueuedSale; avisar: (texto: string) => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [preguntando, setPreguntando] = useState(false);
  const estado = estadoDeVenta(venta);
  const conflicto = conflictoDeFila(venta);
  const monto = montoDeVenta(venta);
  const ajena = esDeOtroCajero(venta.payload, getCashierId());
  const folio = venta.revision?.publicId ?? venta.pending?.publicId;
  const totalNuevo = conflicto?.kind === 'TOTAL_CHANGED' ? conflicto.total : null;
  const devolver = conflicto?.kind === 'REFUND_REQUIRED';

  async function enviar(accion: (id: string) => Promise<ManualResult>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      avisar(avisoDe(await accion(venta.id)));
    } catch {
      avisar(`No se pudo enviar. ${SIGUE_GUARDADA}`);
    } finally {
      setOcupado(false);
    }
  }

  async function resolver() {
    await resolveQueued(venta.id);
    setPreguntando(false);
    avisar('Venta quitada de la lista.');
  }

  return (
    <li className={styles.venta} data-estado={estado}>
      <div className={styles.cabeza}>
        <b className={styles.cliente}>{clienteDePayload(venta.payload)}</b>
        <b className={styles.monto}>{monto == null ? '' : money(monto)}</b>
      </div>
      <p className={styles.detalle}>
        {[hora24(venta.createdAt), detalleDeVenta(venta.payload), folio]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className={styles.motivo}>
        <span className={styles.estado}>{ESTADO[estado]}</span>
        {motivoEnPalabras(venta)}
      </p>
      {estado === 'EN_CAMINO' ? null : <p className={styles.consejo}>{consejoDeFila(venta)}</p>}
      {venta.supervisorClosedAt ? (
        <p className={styles.nota}>Ya quedó reportada en un corte.</p>
      ) : null}
      {ajena ? (
        <p className={styles.nota}>
          La vendió otra persona: se sube cuando ella entre a esta caja.
        </p>
      ) : null}

      {preguntando ? (
        <div className={styles.pregunta}>
          <p>{preguntaDeResolver(venta) ?? '¿Ya le devolviste el dinero al cliente?'}</p>
          <div className={styles.botones}>
            <button type="button" className={styles.peligro} onClick={() => void resolver()}>
              Sí, quitar de la lista
            </button>
            <button type="button" onClick={() => setPreguntando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.botones}>
          {totalNuevo != null && !ajena ? (
            <button
              type="button"
              className={styles.principal}
              disabled={ocupado}
              onClick={() => void enviar(confirmAndSend)}
            >
              Confirmar {money(totalNuevo)} y enviar
            </button>
          ) : null}
          {!ajena && !devolver && totalNuevo == null ? (
            <button
              type="button"
              className={styles.principal}
              disabled={ocupado}
              onClick={() => void enviar(retryNow)}
            >
              {ocupado ? 'Enviando' : 'Reintentar'}
            </button>
          ) : null}
          {estado === 'POR_REVISAR' ? (
            <button type="button" disabled={ocupado} onClick={() => setPreguntando(true)}>
              {devolver ? 'Ya devolví' : 'Resolver: devolver o anular'}
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}
