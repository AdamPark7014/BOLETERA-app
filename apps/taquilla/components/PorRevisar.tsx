'use client';

import { useEffect, useState } from 'react';
import { Input } from '@boletera/ui';
import { ManagerPinDialog } from '@/components/ManagerPinDialog';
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
import { getCashierId, resolvePendingSale, type OfflinePosPayload } from '@/lib/pos';
import { conflictoDeFila, consejoDeFila, preguntaDeResolver } from '@/lib/queue-advice';
import {
  clienteDePayload,
  detalleDeVenta,
  esDeOtroCajero,
  estadoDeVenta,
  hora24,
  montoDeVenta,
  motivoEnPalabras,
  tenderDePayload,
  yaResuelta,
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
/** Letras mínimas del motivo (el API pide las mismas). */
const LETRAS_MOTIVO = 8;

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

export function PorRevisar({
  ventas,
  alPreguntar,
}: {
  ventas: QueuedSale[];
  /** Se abre o se cierra el diálogo de resolver: la pantalla apaga sus atajos mientras tanto. */
  alPreguntar?: (abierto: boolean) => void;
}) {
  const [aviso, setAviso] = useState<string | null>(null);
  const [porResolver, setPorResolver] = useState<QueuedSale | null>(null);
  const [motivo, setMotivo] = useState('');
  // Resolver queda anotado en el servidor: sin red no se puede y la venta se queda en la lista.
  const [sinRed, setSinRed] = useState(false);
  useEffect(() => {
    const ver = () => setSinRed(!navigator.onLine);
    ver();
    window.addEventListener('online', ver);
    window.addEventListener('offline', ver);
    return () => {
      window.removeEventListener('online', ver);
      window.removeEventListener('offline', ver);
    };
  }, []);

  const preguntar = (venta: QueuedSale | null) => {
    setMotivo('');
    setPorResolver(venta);
    alPreguntar?.(Boolean(venta));
  };

  async function resolver(venta: QueuedSale, managerPin: string) {
    if (motivo.trim().length < LETRAS_MOTIVO) {
      throw new Error(`Escribe el motivo: al menos ${LETRAS_MOTIVO} letras.`);
    }
    const { terminalId, sessionId } = venta.payload as OfflinePosPayload;
    await resolvePendingSale({
      terminalId,
      sessionId,
      clientSaleId: venta.id,
      total: montoDeVenta(venta) ?? 0,
      forma: tenderDePayload(venta.payload),
      detalle: detalleDeVenta(venta.payload),
      motivo: motivo.trim(),
      managerPin,
    });
    await resolveQueued(venta.id);
    preguntar(null);
    setAviso('Venta resuelta y quitada de la lista.');
  }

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
          <Venta key={v.id} venta={v} avisar={setAviso} resolver={preguntar} sinRed={sinRed} />
        ))}
      </ul>
      <ManagerPinDialog
        open={porResolver !== null}
        title="Resolver la venta"
        detail={`${porResolver ? (preguntaDeResolver(porResolver) ?? '') : ''} La venta sale de la lista, queda anotado quién y por qué, y ya no se registra.`.trim()}
        confirmLabel="Quitar de la lista"
        danger
        onCancel={() => preguntar(null)}
        onConfirm={(pin) => resolver(porResolver!, pin)}
      >
        <Input
          id="resolver-motivo"
          label="Motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Qué se hizo con el cliente"
          inputSize="lg"
        />
      </ManagerPinDialog>
    </section>
  );
}

function Venta({
  venta,
  avisar,
  resolver,
  sinRed,
}: {
  venta: QueuedSale;
  avisar: (texto: string) => void;
  resolver: (venta: QueuedSale) => void;
  sinRed: boolean;
}) {
  const [ocupado, setOcupado] = useState(false);
  const resuelta = yaResuelta(venta);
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

  async function quitar() {
    await resolveQueued(venta.id);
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
      {venta.supervisorClosedAt || venta.avisadaEn?.length ? (
        <p className={styles.nota}>Ya quedó reportada en un corte.</p>
      ) : null}
      {ajena ? (
        <p className={styles.nota}>
          La vendió otra persona: se sube cuando ella entre a esta caja.
        </p>
      ) : null}

      <div className={styles.botones}>
        {resuelta ? (
          <button type="button" onClick={() => void quitar()}>
            Quitar de la lista
          </button>
        ) : null}
        {totalNuevo != null && !ajena && !resuelta ? (
          <button
            type="button"
            className={styles.principal}
            disabled={ocupado}
            onClick={() => void enviar(confirmAndSend)}
          >
            Confirmar {money(totalNuevo)} y enviar
          </button>
        ) : null}
        {!ajena && !devolver && totalNuevo == null && !resuelta ? (
          <button
            type="button"
            className={styles.principal}
            disabled={ocupado}
            onClick={() => void enviar(retryNow)}
          >
            {ocupado ? 'Enviando' : 'Reintentar'}
          </button>
        ) : null}
        {estado === 'POR_REVISAR' && !resuelta ? (
          <button type="button" disabled={ocupado || sinRed} onClick={() => resolver(venta)}>
            {devolver ? 'Ya devolví' : 'Resolver: devolver o anular'}
          </button>
        ) : null}
      </div>
      {estado === 'POR_REVISAR' && !resuelta && sinRed ? (
        <p className={styles.nota}>Para resolverla hace falta red. Se queda en la lista.</p>
      ) : null}
    </li>
  );
}
