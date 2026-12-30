'use client';

/**
 * Panel nuevo, «Por evento»: cuánto lleva vendido cada evento y la puerta a su embudo. El dinero del periodo y su reparto
 * por evento ya están en Reportes, a una pestaña: aquí no se repiten.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Glifo } from '@boletera/ui/src/sistema';
import { hasCapability } from '@/lib/permissions';
import { listEvents, type EventRow } from '@/lib/platform-api';
import { useEventSalesPace } from '@/lib/queries/metrics';
import { ritmoDe } from '@/lib/sistema-hoy';
import { NoAccess } from '../events/_ticket/NoAccess';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { Segment } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { formatCount } from '../events/_ticket/read';
import { cuando, dinero } from '../../sistema/_panel/formatos';
import { ordenarPorEvento, parteDe, type VistaPorEvento } from './por-evento';
import own from './por-evento.module.scss';

const VISTAS: { value: VistaPorEvento; label: string }[] = [
  { value: 'proximos', label: 'Próximos' },
  { value: 'vendidos', label: 'Más vendidos' },
  { value: 'pasados', label: 'Ya pasaron' },
];
const DE_ENTRADA = 10;

const VACIO: Record<VistaPorEvento, string> = {
  proximos: 'No hay eventos por venir.',
  vendidos: 'Ningún evento por venir ha vendido boletos.',
  pasados: 'Todavía no termina ningún evento.',
};

export function PorEvento() {
  const session = useSession();
  const { token } = session;
  const canSee = hasCapability(session.role, 'analytics.view');
  const [vista, setVista] = useState<VistaPorEvento>('proximos');
  const [eventos, setEventos] = useState<EventRow[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [intento, setIntento] = useState(0);
  const [todos, setTodos] = useState(false);
  // El dinero y la meta solo existen para lo que viene; si no llegan, la lista se lee igual.
  const ritmo = useEventSalesPace();
  const ritmos = new Map((ritmo.data?.events ?? []).map((f) => [f.eventId, f]));

  useEffect(() => {
    if (!token || !canSee) return;
    let vivo = true;
    setError(null);
    listEvents(token)
      .then((lista) => vivo && setEventos(Array.isArray(lista) ? lista : []))
      .catch((causa: unknown) => vivo && setError(causa));
    return () => {
      vivo = false;
    };
  }, [token, canSee, intento]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;

  const lista = ordenarPorEvento(eventos ?? [], vista, Date.now());
  const visibles = todos ? lista : lista.slice(0, DE_ENTRADA);
  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Por evento</h1>
        {canSee || session.status === 'loading' ? (
          <p className={styles.quiet}>
            Lo vendido con cargos y cuánto debería llevar cada uno. Toca un evento para ver su
            embudo.
          </p>
        ) : (
          <NoAccess />
        )}
      </header>
      {!canSee && session.status !== 'loading' ? null : error ? (
        <ApiErrorView
          error={error}
          context="abrir los eventos"
          onRetry={() => setIntento((n) => n + 1)}
        />
      ) : !eventos ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando eventos">
          <div className={styles.skeleton} style={{ height: 320 }} />
        </div>
      ) : (
        <>
          <div className={own.vistas}>
            <Segment
              label="Qué eventos"
              value={vista}
              options={VISTAS}
              onChange={(v) => {
                setVista(v);
                setTodos(false);
              }}
            />
          </div>
          {lista.length === 0 ? (
            <p className={styles.quiet}>{VACIO[vista]}</p>
          ) : (
            <ul className={own.lista}>
              {visibles.map((e) => {
                const vendidos = e.soldQuantity ?? 0;
                const suyo = ritmos.get(e.id);
                const r = suyo
                  ? ritmoDe(suyo, true, {
                      vendidos,
                      empieza: e.startsAt,
                      capacidad: e.totalCapacity,
                    })
                  : null;
                return (
                  <li key={e.id}>
                    <Link href={`/events/${e.id}/analytics`} className={own.fila}>
                      <span className={own.quien}>
                        <b>{e.title}</b>
                        {/* Una gira repite el título: la fecha y la sala distinguen cada función. */}
                        <span>
                          {[e.startsAt ? cuando(e.startsAt) : null, e.venue?.name]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className={own.avance}>
                        <span className={own.barra} aria-hidden="true">
                          <i
                            style={{
                              width: vendidos
                                ? `max(4px, ${Math.min(100, (vendidos / Math.max(1, e.totalCapacity)) * 100)}%)`
                                : 0,
                            }}
                          />
                          {r?.esperado != null ? <s style={{ left: `${r.esperado}%` }} /> : null}
                        </span>
                        {r ? (
                          <span>
                            <em data-tono={r.tono}>{r.texto}</em>
                            {r.esperado != null ? (
                              <>
                                <i className={own.punto}> · </i>
                                <small>debería llevar {r.esperado} %</small>
                              </>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                      <span className={own.cuanto}>
                        <b>
                          {suyo
                            ? dinero(suyo.grossRevenue)
                            : `${formatCount(vendidos)} ${vendidos === 1 ? 'boleto' : 'boletos'}`}
                        </b>
                        <span>
                          {e.totalCapacity > 0
                            ? suyo
                              ? `${formatCount(vendidos)} de ${formatCount(e.totalCapacity)} · ${parteDe(vendidos, e.totalCapacity)}`
                              : `${parteDe(vendidos, e.totalCapacity)} de ${formatCount(e.totalCapacity)}`
                            : 'Sin cupo definido'}
                        </span>
                      </span>
                      <Glifo nombre="caret-right" peso="bold" tam={16} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {lista.length > visibles.length ? (
            <button type="button" className={own.mas} onClick={() => setTodos(true)}>
              Ver los {formatCount(lista.length)}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
