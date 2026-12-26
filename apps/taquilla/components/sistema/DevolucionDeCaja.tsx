'use client';

/**
 * «Devuelve $X» de una venta que la terminal cobró y quedó sin boleto (sistema único). Pide la referencia de la
 * devolución y deja una salida: con la terminal descompuesta la caja no puede quedarse tapada; la venta sigue por
 * devolver y el corte no cierra sin el PIN de gerente.
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { refundScreenTexts, type PendingRefund } from '@boletera/shared';
import { V4Root, type V4Theme } from '@boletera/ui';
import { money } from '@/lib/cash';
import { idDeDevolucion, listarCongeladas, sinSaber } from '@/lib/cobro-terminal';
import { CONGELADAS_EVENT, dejarAlGerente, marcarDevuelta } from '@/lib/terminal-aparato';
import { ConfirmarSinBoleto } from './ConfirmarSinBoleto';
import { CamposDeDevolucion, useDevolucion } from './devolver';
import styles from '@/components/PendingRefundScreen.module.scss';

const buscar = (id: string) => listarCongeladas(localStorage).find((v) => idDeDevolucion(v) === id);

export function DevolucionDeCaja({
  devolucion,
  cuantas,
  theme,
}: {
  devolucion: PendingRefund;
  cuantas: number;
  theme: V4Theme;
}) {
  const titulo = useId();
  const venta = buscar(devolucion.id);
  const campos = useDevolucion(venta?.forma === 'CASH');
  const [leida, setLeida] = useState(false);
  const [, setVuelta] = useState(0);
  // La venta puede cambiar en otra pestaña o con un reintento: se vuelve a leer.
  useEffect(() => {
    const releer = () => setVuelta((n) => n + 1);
    window.addEventListener('storage', releer);
    window.addEventListener(CONGELADAS_EVENT, releer);
    return () => {
      window.removeEventListener('storage', releer);
      window.removeEventListener(CONGELADAS_EVENT, releer);
    };
  }, []);
  // Unos instantes para leerla: un Enter repetido de la venta no la cierra.
  useEffect(() => {
    const espera = setTimeout(() => setLeida(true), 800);
    return () => clearTimeout(espera);
  }, []);
  const textos = refundScreenTexts(devolucion, money);
  // Un cobro enviado sin respuesta: antes de devolver se pregunta al servidor.
  const enDuda = venta ? sinSaber(venta) : false;

  const yaDevolvi = () => {
    if (!leida) return;
    if (!venta) {
      campos.setAviso(
        'Esta venta ya no está en este equipo: no se puede anotar aquí. Avisa al gerente.'
      );
      return;
    }
    void campos.confirmar((ref, gerente, efe) => marcarDevuelta(venta, ref, gerente, efe));
  };

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    // Las teclas son de esta pantalla: los atajos de la venta no las reciben.
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && e.repeat)) e.preventDefault();
  };

  return (
    <V4Root theme={theme} className={styles.overlay}>
      <div
        className={styles.frame}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titulo}
        onKeyDown={teclas}
      >
        <div className={styles.scroll}>
          <section className={`${styles.card} ${enDuda || campos.unToque ? '' : styles.conCampos}`}>
            <div className={styles.head}>
              {cuantas > 1 ? <span className={styles.count}>1 de {cuantas}</span> : null}
            </div>
            <h1 id={titulo} className={styles.title}>
              <span className={styles.titleSide}>{enDuda ? 'Antes de devolver' : 'Devuelve'}</span>{' '}
              <span className={styles.amount}>{money(devolucion.amount)}</span>{' '}
              <span className={styles.titleSide}>{enDuda ? 'confirma' : 'al cliente'}</span>
            </h1>
            <div className={styles.body}>
              <p className={styles.lead}>{venta?.fallo ?? textos.lead}</p>
              <ul className={styles.lines}>
                {textos.lines.map((linea) => (
                  <li key={linea}>{linea}</li>
                ))}
                {venta?.referencia ? <li>Ref. del cobro {venta.referencia}</li> : null}
              </ul>
              <p className={styles.warning}>{textos.warning}</p>
              {enDuda && venta ? (
                <div style={{ marginTop: 16 }}>
                  <ConfirmarSinBoleto
                    key={venta.id}
                    venta={venta}
                    claseBoton={styles.button}
                    onCambio={() => setVuelta((n) => n + 1)}
                  />
                </div>
              ) : null}
              {enDuda ? null : (
                <CamposDeDevolucion
                  d={campos}
                  estilo={{ display: 'grid', gap: 6, marginTop: 16, fontSize: 16 }}
                  estiloCampo={{
                    minHeight: 56,
                    padding: '0 14px',
                    fontSize: 18,
                    borderRadius: 12,
                    border: '1px solid currentColor',
                    background: 'transparent',
                    color: 'inherit',
                  }}
                  autoFocus
                />
              )}
            </div>
          </section>
        </div>
        <div className={styles.bar} style={{ flexDirection: 'column', alignItems: 'center' }}>
          {!enDuda && campos.falta ? (
            <p role="status" className={styles.falta}>
              {campos.falta}
            </p>
          ) : null}
          {enDuda ? null : (
            <button
              type="button"
              className={styles.button}
              aria-disabled={!leida || !campos.listo}
              onClick={yaDevolvi}
            >
              {campos.unToque ? `Ya devolví ${money(devolucion.amount)}` : 'Registrar devolución'}
            </button>
          )}
          <button
            type="button"
            onClick={() => (leida ? dejarAlGerente(devolucion.id) : undefined)}
            style={{
              minHeight: 56,
              width: 'min(100%, 560px)',
              marginTop: 8,
              fontSize: 17,
              background: 'transparent',
              border: 0,
              color: 'inherit',
              textDecoration: 'underline',
            }}
          >
            Lo resuelve el gerente
          </button>
        </div>
      </div>
    </V4Root>
  );
}
