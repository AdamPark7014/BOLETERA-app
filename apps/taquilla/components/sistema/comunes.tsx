'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { Glifo } from '@boletera/ui/src/sistema';
import type { OpsStatus } from '@/components/NetStatus';
import type { ShiftInfo } from '@/components/v5/shift-context';
import { TOKEN_WARN_MINUTES } from '@/lib/auth';
import type { ModeloVenta } from './modelo';

export type Caja = {
  terminal: string;
  nombre: string;
  corto: string;
  turno: ShiftInfo;
  red: OpsStatus;
  impresora: boolean;
  conectarImpresora: (() => void) | null;
  /** Cobros de terminal que quedaron anotados o sin boleto en este equipo. */
  cobros?: {
    porRegistrar: number;
    porDevolver: number;
    registrada: unknown;
    verPorRegistrar: () => void;
    verPorDevolver: () => void;
    imprimirRegistrada: () => void;
  };
};

/** Avisos que no dependen de la pantalla: red, turno, cobro sin cerrar y apartados. */
export function Avisos({ m }: { m: ModeloVenta }) {
  const hay =
    m.sinRed ||
    m.sinTurno ||
    m.avisoReintento ||
    (m.cobroSinCerrar && !m.cobrando) ||
    m.avisoApartado ||
    m.lugarPerdido ||
    m.preguntaSoltar;
  if (!hay) return null;
  return (
    <div className="avisos-v">
      {m.lugarPerdido ? (
        <p className="aviso mal" role="alert" data-aviso-perdido="">
          <span>
            <b>El apartado venció</b>
            <span>
              {m.sinRed
                ? 'Los lugares ya no están apartados y sin red no se pueden apartar otra vez.'
                : 'Los lugares ya no están apartados. Revísalos: al confirmar se apartan otra vez.'}
            </span>
          </span>
        </p>
      ) : null}
      {m.preguntaSoltar ? (
        <div className="aviso" role="alert">
          <span>
            <b>Hay lugares apartados</b>
            <span>¿Soltar el último o seguir cobrando?</span>
          </span>
          <button type="button" className="btn" onClick={m.onSoltarUltimo}>
            Soltar
          </button>
          <button type="button" className="btn" onClick={m.onSeguirCobrando}>
            Seguir
          </button>
        </div>
      ) : null}
      {m.avisoApartado ? (
        <div className="aviso" role="status" data-aviso-apartado="">
          <span>
            <span>{m.avisoApartado.texto}</span>
          </span>
          {m.avisoApartado.renovable ? (
            <button type="button" className="btn" disabled={m.renovando} onClick={m.onRenovar}>
              Más tiempo
            </button>
          ) : null}
        </div>
      ) : null}
      {m.sinRed ? (
        <p className="aviso" role="status">
          <Glifo nombre="wifi-slash" peso="bold" tam={20} />
          <span>
            <b>Sin red</b>
            <span>La venta queda guardada en este equipo y el folio dirá «En cola».</span>
          </span>
        </p>
      ) : null}
      {m.avisoReintento || (m.cobroSinCerrar && !m.cobrando) ? (
        <div className="aviso mal" role="alert">
          <span>
            <b>Cobro sin cerrar</b>
            <span>
              {m.avisoReintento ??
                'Hay un cobro sin cerrar. Repítelo con la misma venta o revísalo con un supervisor.'}
            </span>
          </span>
          {m.cobroSinCerrar ? (
            <button type="button" className="btn" onClick={m.onRevisar}>
              Revisar con supervisor
            </button>
          ) : null}
          {m.avisoReintento ? (
            <button type="button" className="btn" onClick={m.onEntendido}>
              Entendido
            </button>
          ) : null}
        </div>
      ) : null}
      {m.sinTurno ? (
        <div className="aviso mal" role="alert">
          <span>
            <b>No hay turno abierto</b>
            <span>Abre turno con tu fondo antes de vender: así el corte cuadra.</span>
          </span>
          <button type="button" className="btn" onClick={m.onAbrirTurno}>
            Abrir turno
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Datos cortos separados por «·». Si no caben en un renglón, baja la parte entera y el punto del corte no se ve
 * (`.partes` en venta-sistema.scss). Un texto ya armado con « · » se reparte igual, sin separar la fila de su butaca.
 */
export function Partes({ de }: { de: string | (string | null | undefined)[] }) {
  const partes =
    typeof de === 'string'
      ? de.replace(/Fila (\S+) · (?=\d)/g, 'Fila\u00a0$1\u00a0·\u00a0').split(' · ')
      : de.filter(Boolean);
  return (
    <span className="partes">
      {partes.map((parte, i) => (
        <Fragment key={i}>
          {i ? ' ' : ''}
          <span>
            <i>{i ? '·\u00a0' : ''}</i>
            {parte}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** La píldora de la caja («Caja 1 · abierta 18:00») y lo que falta por subir. */
export function PildoraCaja({ caja }: { caja: Caja }) {
  const { turno, red, cobros } = caja;
  const pendientes = red.pendingSales + red.pendingScans;
  const sesion =
    red.tokenMinutesLeft != null && red.tokenMinutesLeft <= TOKEN_WARN_MINUTES
      ? red.tokenMinutesLeft
      : null;
  return (
    <>
      {cobros?.porDevolver ? (
        <button type="button" className="pill bad" onClick={cobros.verPorDevolver}>
          {cobros.porDevolver} por devolver
        </button>
      ) : null}
      {cobros?.porRegistrar ? (
        <button type="button" className="pill warn" onClick={cobros.verPorRegistrar}>
          {cobros.porRegistrar} por registrar
        </button>
      ) : null}
      {cobros?.registrada ? (
        <button type="button" className="pill ok" onClick={cobros.imprimirRegistrada}>
          Registrada · Imprimir
        </button>
      ) : null}
      {sesion != null ? <span className="pill bad">Sesión {sesion} min</span> : null}
      {red.conflicts > 0 ? <span className="pill warn">{red.conflicts} conflictos</span> : null}
      {red.reviewSales > 0 ? (
        <Link href="/corte#por-revisar" className="pill bad">
          {red.reviewSales} por revisar
        </Link>
      ) : null}
      {pendientes > 0 ? <span className="pill warn">{pendientes} por subir</span> : null}
      {turno.stale ? (
        <Link href="/corte" className="pill warn">
          Turno de otro día · corte
        </Link>
      ) : (
        <span className={turno.abierto ? 'pill ok' : 'pill bad'}>
          {caja.terminal || 'Caja'}
          {turno.abierto
            ? turno.openedLabel
              ? ` · abierta ${turno.openedLabel}`
              : ' · abierta'
            : ' · sin turno'}
        </span>
      )}
    </>
  );
}

const PASOS = ['Función', 'Lugares', 'Cobrar', 'Imprimir'] as const;

/** Los cuatro pasos de la venta (escritorio y tableta) y la barrita del teléfono. */
export function Pasos({ paso }: { paso: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="pasos" aria-label={`Paso ${paso} de 4`}>
      {PASOS.map((t, i) => (
        <li key={t} className={i + 1 < paso ? 'ya' : i + 1 === paso ? 'on' : undefined}>
          <span>
            {i + 1 < paso ? <Glifo nombre="check" peso="bold" tam={16} /> : null}
            {t}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Avance({ paso }: { paso: 1 | 2 | 3 | 4 }) {
  return (
    <div className="avance" aria-hidden="true">
      {PASOS.map((t, i) => (
        <i key={t} className={i + 1 < paso ? 'ya' : i + 1 === paso ? 'on' : undefined} />
      ))}
    </div>
  );
}
