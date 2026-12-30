'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { V4Button, V4Icon, V4Skeleton, V4State } from '@boletera/ui';
import { WEB_URL } from '@/lib/web-url';
import type { SeccionEdicion } from '../../_editar/editar-logica';
import { BarraAccion, Dialogo, type EstadoBarra } from './componentes';
import own from './edit-sections.module.scss';

export type PublishCheck = {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'blocker';
  message: string;
  detail?: string;
  action?: { id: string; label: string; detail?: string };
};

export type PublishValidation = {
  eventId: string;
  ready: boolean;
  progress: { total: number; passed: number; warnings: number; blockers: number };
  checks: PublishCheck[];
};

/** Adónde lleva cada punto de la lista: la pestaña que lo corrige o la pantalla del evento que lo configura. */
function checkTarget(
  check: PublishCheck,
  eventId: string,
  venueId: string
): { tab?: SeccionEdicion; href?: string; label: string } | null {
  if (check.status === 'ok') return null;
  if (check.action?.id === 'edit_image' || check.id === 'images') {
    return { tab: 'basics', label: 'Agregar imagen' };
  }
  if (check.action?.id === 'edit_sales' || check.id === 'sales_window') {
    return { tab: 'schedule', label: 'Poner horarios de venta' };
  }
  if (check.id === 'channels') {
    return { href: `/events/${eventId}?seccion=canales`, label: 'Repartir canales' };
  }
  if (check.id === 'map' && venueId) {
    return { href: `/venues/${venueId}/map`, label: 'Ver el plano' };
  }
  return null;
}

/** «4 aviso(s) de geometría» / «4 avisos en el mapa» dicho como lo ve quien arma el evento. */
function avisosDelPlano(texto: string): string {
  return texto.replace(
    /(\d+)\s+(?:aviso\(s\)\s+de geometría|avisos?\s+en el mapa)/i,
    (_, n: string) => `${n} ${n === '1' ? 'detalle' : 'detalles'} por revisar en el plano`
  );
}

/**
 * Los avisos del servidor traen nombres de variables y de campos internos, y mandan a «pestañas» que en esta pantalla
 * no existen; aquí se dicen con las palabras y los lugares de este panel.
 */
function plainDetail(check: PublishCheck): string | undefined {
  if (check.id === 'channels' && check.status !== 'ok') {
    return 'Reparte el 100 % entre web, taquilla y API en «Canales», dentro del evento (no en Editar). El botón te lleva ahí.';
  }
  if (!check.detail) return undefined;
  if (check.id === 'map' && /layout/i.test(check.detail)) {
    return 'El plano del recinto todavía no está publicado. Ábrelo con «Ver el plano».';
  }
  if (/[A-Z]{3,}_[A-Z_]{3,}|metadata\./.test(check.detail)) return undefined;
  // El servidor nombra el campo técnico; para quien edita es la explicación de la pestaña Datos.
  return check.detail.replace(/\s*\(capacityExplanation\)/, ' en la pestaña Datos');
}

function plainMessage(check: PublishCheck): string {
  if (check.id === 'payment' && /demo/i.test(check.message)) {
    return 'Los cobros están en modo de prueba: no se cobra dinero real.';
  }
  if (check.id === 'refund' && /metadata/i.test(check.message + (check.detail ?? ''))) {
    return 'Se puede reembolsar, pero no hay reglas de reembolso por escrito.';
  }
  if (check.id === 'map') return avisosDelPlano(check.message);
  return check.message;
}

/** Los dos números del aviso de cupo, tal como los dice el servidor: lo que hay y lo que quedaría. */
function numerosDelCupo(check: PublishCheck): { actual: string | null; nuevo: string | null } {
  const actual = /cupo declarado \(([\d.,]+)\)/i.exec(check.message)?.[1] ?? null;
  const nuevo =
    /([\d.,]+)\s*(?:butacas|lugares)/i.exec(check.action?.label ?? '')?.[1] ??
    /(?:butacas|lugares) del mapa \(([\d.,]+)\)/i.exec(check.message)?.[1] ??
    null;
  return { actual, nuevo };
}

const ESTADO_TEXTO = { ok: 'Listo', warning: 'Aviso', blocker: 'Falta' } as const;
const ESTADO_ICONO = { ok: 'check', warning: 'warning', blocker: 'x' } as const;

export function PublicarPanel({
  validation,
  state,
  onRetry,
  onSyncCapacity,
  onGoTab,
  onPublish,
  publishing,
  published,
  status,
  slug,
  venueId,
  saving,
  eventId,
  puedePublicar,
}: {
  validation: PublishValidation | null;
  state: 'idle' | 'loading' | 'error' | 'ready';
  onRetry: () => void;
  onSyncCapacity: () => void;
  onGoTab: (tab: SeccionEdicion) => void;
  onPublish: () => void;
  publishing: boolean;
  published: { totalSeats: number; sections: number } | null;
  status: string;
  slug: string;
  venueId: string;
  saving: boolean;
  eventId: string;
  puedePublicar: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  // Igualar el cupo cambia un número que el promotor escribió: antes se le dicen los dos.
  const [igualar, setIgualar] = useState<{ actual: string | null; nuevo: string | null } | null>(
    null
  );
  // Un segundo toque rápido no lanza otra publicación: el candado se cierra en el mismo instante del toque.
  const candado = useRef(false);

  if (state === 'loading' && !validation) {
    return (
      <div className={own.pila} aria-busy="true" aria-label="Revisando qué falta para publicar">
        <V4Skeleton height={96} radius={22} />
        <V4Skeleton height={72} radius={16} />
        <V4Skeleton height={72} radius={16} />
      </div>
    );
  }
  if (state === 'error' && !validation) {
    return (
      <V4State
        kind="error"
        title="No se pudo cargar la lista de comprobación"
        action={
          <V4Button variant="secondary" onClick={onRetry}>
            Reintentar
          </V4Button>
        }
      >
        Revisa tu conexión e inténtalo otra vez.
      </V4State>
    );
  }
  if (!validation) return null;

  const { progress, ready, checks } = validation;
  const live = status === 'SCHEDULED' || status === 'LIVE' || status === 'ON_SALE';
  // Primero lo que falta, luego los avisos y al final lo que ya está bien.
  const rank = { blocker: 0, warning: 1, ok: 2 } as const;
  const sorted = [...checks].sort((a, b) => rank[a.status] - rank[b.status]);
  const percent = progress.total > 0 ? Math.round((progress.passed / progress.total) * 100) : 0;
  const titulo = live
    ? 'El evento ya está publicado'
    : ready
      ? progress.warnings > 0
        ? 'Listo para publicar, con avisos'
        : 'Todo listo para publicar'
      : progress.blockers === 1
        ? 'Falta 1 punto para publicar'
        : `Faltan ${progress.blockers} puntos para publicar`;

  const estado: EstadoBarra = publishing
    ? { tono: 'guardando', texto: 'Publicando…' }
    : confirming
      ? { tono: 'cambios', texto: 'Se crean los boletos y el evento sale a la venta en la tienda.' }
      : live
        ? { tono: 'ok', texto: 'Publicado' }
        : ready
          ? { tono: 'ok', texto: titulo }
          : {
              tono: 'limpio',
              texto: 'El botón se activa cuando no quede ningún punto en «Falta».',
            };

  function publicar() {
    if (candado.current || publishing) return;
    candado.current = true;
    setConfirming(false);
    onPublish();
    // Se suelta cuando la pantalla ya recibió el resultado (publishing vuelve a false).
    window.setTimeout(() => {
      candado.current = false;
    }, 1500);
  }

  return (
    <div className={own.pila}>
      <section className={own.tarjeta} aria-labelledby="publicar-titulo">
        <header className={own.publicarCabeza}>
          <div>
            <h2 id="publicar-titulo" className={own.tarjetaTitulo}>
              {titulo}
            </h2>
            <p className={own.tarjetaNota}>
              {progress.passed} de {progress.total} puntos en orden
              {progress.warnings > 0
                ? ` · ${progress.warnings} ${progress.warnings === 1 ? 'aviso' : 'avisos'}`
                : ''}
            </p>
          </div>
          <div
            className={own.progreso}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="Avance de la lista de publicación"
          >
            <span style={{ width: `${percent}%` }} />
          </div>
        </header>
        <ul className={own.puntos}>
          {sorted.map((check) => {
            const target = checkTarget(check, eventId, venueId);
            const detail = plainDetail(check);
            return (
              <li key={check.id} className={own.punto} data-status={check.status}>
                <span className={own.puntoMarca} aria-hidden="true">
                  <V4Icon name={ESTADO_ICONO[check.status]} size={16} />
                </span>
                <div className={own.puntoCuerpo}>
                  <p className={own.puntoEtiqueta}>
                    {check.label}
                    <span className={own.puntoEstado}>{ESTADO_TEXTO[check.status]}</span>
                  </p>
                  <p className={own.puntoTexto}>{plainMessage(check)}</p>
                  {detail ? <p className={own.puntoTexto}>{detail}</p> : null}
                </div>
                {check.action?.id === 'sync_capacity' ? (
                  <V4Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setIgualar(numerosDelCupo(check))}
                    disabled={saving}
                  >
                    {check.action.label}
                  </V4Button>
                ) : target?.tab ? (
                  <V4Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onGoTab(target.tab as SeccionEdicion)}
                  >
                    {target.label}
                  </V4Button>
                ) : target?.href ? (
                  <V4Button as={Link} href={target.href} variant="secondary" size="sm">
                    {target.label}
                  </V4Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {published ? (
          <p className={own.publicado} role="status">
            <V4Icon name="check-circle" size={18} />
            Publicado: {published.totalSeats.toLocaleString('es-MX')} boletos en{' '}
            {published.sections} {published.sections === 1 ? 'zona' : 'zonas'}.
          </p>
        ) : null}
      </section>

      <BarraAccion estado={estado}>
        <V4Button variant="ghost" onClick={onRetry} disabled={saving || publishing}>
          Actualizar lista
        </V4Button>
        {live && slug ? (
          <V4Button
            as="a"
            variant="secondary"
            href={`${WEB_URL}/events/${encodeURIComponent(slug)}`}
            target="_blank"
            rel="noreferrer"
          >
            Ver en la tienda
            <V4Icon name="arrow-up-right" size={16} />
          </V4Button>
        ) : null}
        {!live && puedePublicar ? (
          confirming ? (
            <>
              <V4Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </V4Button>
              <V4Button variant="primary" disabled={!ready || publishing} onClick={publicar}>
                Sí, publicar
              </V4Button>
            </>
          ) : (
            <V4Button
              variant="primary"
              disabled={!ready || publishing}
              onClick={() => setConfirming(true)}
            >
              {publishing ? 'Publicando…' : 'Publicar evento'}
            </V4Button>
          )
        ) : null}
      </BarraAccion>

      {igualar ? (
        <Dialogo
          titulo="¿Igualar el cupo al mapa?"
          descripcion={
            igualar.actual && igualar.nuevo
              ? `El cupo del evento cambia de ${igualar.actual} a ${igualar.nuevo} boletos, que son los lugares del mapa.`
              : 'El cupo del evento pasa a ser el número de lugares del mapa.'
          }
          onCerrar={() => setIgualar(null)}
          pie={
            <>
              <V4Button variant="ghost" onClick={() => setIgualar(null)} data-foco="">
                Cancelar
              </V4Button>
              <V4Button
                variant="primary"
                onClick={() => {
                  setIgualar(null);
                  onSyncCapacity();
                }}
              >
                {igualar.nuevo ? `Igualar a ${igualar.nuevo}` : 'Igualar cupo'}
              </V4Button>
            </>
          }
        >
          {igualar.actual && igualar.nuevo ? (
            <dl className={own.cambioCupo}>
              <div>
                <dt>Ahora</dt>
                <dd>{igualar.actual}</dd>
              </div>
              <V4Icon name="arrow-right" size={20} />
              <div>
                <dt>Quedaría</dt>
                <dd>{igualar.nuevo}</dd>
              </div>
            </dl>
          ) : null}
          <p className={own.dialogoNota}>
            Si vender menos que el mapa es a propósito, deja el cupo como está y explica la
            diferencia en la pestaña Datos (mínimo 20 caracteres).
          </p>
        </Dialogo>
      ) : null}
    </div>
  );
}
