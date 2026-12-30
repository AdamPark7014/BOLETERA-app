'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { V4Button, V4Icon, V4Segmented, V4Skeleton, V4State } from '@boletera/ui';
import { ApiError, adminApi, getStoredToken } from '@/lib/api';
import { useAccessMetrics } from '@/lib/queries/metrics';
import { hasCapability } from '@/lib/permissions';
import { useSession } from '@/lib/use-session';
import { EventoArte, matizDeEvento } from '../_listas/EventoArte';
import { useArteEventos } from '../_listas/useArteEventos';
import { claveDiaMx, diaCorto, partesDeClave } from '../_listas/fechas';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { EntradasEnVivo } from './EntradasEnVivo';
import { PuertasDelEvento } from './PuertasDelEvento';
import { RevisionDePuerta } from './RevisionDePuerta';
import s from './dia.module.scss';
import { formatCount, formatPercentPoints } from './_lib/format';
import { ACCESS_RANGE_OPTIONS, buildAccessRange, type AccessRangeKey } from './_lib/range';

const RANGE_OPTIONS = ACCESS_RANGE_OPTIONS.map((key) => ({
  value: key,
  label: buildAccessRange(key).label,
}));

export function PuertaPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <PuertaBody />
      </AdminFrame>
    </Suspense>
  );
}

type DayEvent = { id: string; title: string; startsAt: string };

/** Funciones que empiezan hoy (o empezaron hace menos de 6 h y siguen en puerta). */
function todaysEvents(list: DayEvent[], now: Date): DayEvent[] {
  // «Hoy» es el día de México, no el del aparato: una tableta con otra zona horaria vería otro día.
  const today = claveDiaMx(now);
  const recent = now.getTime() - 6 * 3_600_000;
  return list
    .filter((e) => {
      const t = new Date(e.startsAt).getTime();
      if (!Number.isFinite(t)) return false;
      return claveDiaMx(t) === today || (t >= recent && t < now.getTime());
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function startTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/** «Hoy · 21:00 h»; si ya empezó ayer y sigue en puerta, «Ayer · 23:30 h». */
function whenLabel(iso: string, now: Date): string {
  const sameDay = claveDiaMx(iso) === claveDiaMx(now);
  return `${sameDay ? 'Hoy' : 'Ayer'} · ${startTime(iso)} h`;
}

/** «sáb 27 feb 2027», en hora de México. */
function dayLabel(now: Date): string {
  const key = claveDiaMx(now);
  const parts = key ? partesDeClave(key) : null;
  return key && parts ? `${diaCorto(key)} ${parts.anio}` : '';
}

function PuertaBody() {
  // Las funciones de hoy van primero: el modo día es para operar la puerta, no para leer métricas
  // (auditoría 20-12: la pantalla abría con «Vendidos 73» de toda la organización y sin evento).
  const [dayEvents, setDayEvents] = useState<DayEvent[] | null>(null);
  // Lo que hay que revisar incluye las funciones recién pasadas que la puerta todavía lista.
  const [reviewEvents, setReviewEvents] = useState<DayEvent[]>([]);
  // Las puertas se dejan listas antes del día: aquí van todas las que siguen a la venta.
  const [allEvents, setAllEvents] = useState<DayEvent[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  useEffect(() => {
    const stored = getStoredToken();
    setToken(stored);
    if (!stored) {
      setDayEvents([]);
      return;
    }
    adminApi<DayEvent[]>('/taquilla/events', stored)
      .then((list) => {
        const all = Array.isArray(list) ? list : [];
        const limit = Date.now() + 12 * 3_600_000;
        const today = todaysEvents(all, new Date());
        setDayEvents(today);
        setAllEvents([
          ...today,
          ...all.filter(
            (e) => new Date(e.startsAt).getTime() > Date.now() && !today.some((t) => t.id === e.id)
          ),
        ]);
        setReviewEvents(all.filter((e) => new Date(e.startsAt).getTime() <= limit));
      })
      .catch(() => setDayEvents([]));
  }, []);
  const arte = useArteEventos(token, Boolean(dayEvents && dayEvents.length > 0));
  const { organizationId, status, role } = useSession();
  const [rangeKey, setRangeKey] = useState<AccessRangeKey>('today');
  const range = useMemo(() => buildAccessRange(rangeKey), [rangeKey]);
  const metricsParams = useMemo(
    () => ({
      from: range.from,
      to: range.to,
      organizationId: organizationId ?? undefined,
    }),
    [organizationId, range.from, range.to]
  );
  const accessQ = useAccessMetrics(metricsParams);
  const rows = accessQ.data?.trafficByAccessPoint.rows ?? [];
  const access = accessQ.data;
  const leader = rows.length > 0 ? Math.max(...rows.map((r) => r.value)) : null;

  const head = (
    <header className={s.cabeza}>
      <div className={s.cabezaTexto}>
        <h1 className={s.titulo}>Acceso y puertas</h1>
        <p className={s.sub}>Modo día del evento · {dayLabel(now)}</p>
      </div>
      <V4Segmented
        className={s.periodo}
        label="Periodo"
        value={rangeKey}
        options={RANGE_OPTIONS}
        onChange={setRangeKey}
      />
    </header>
  );

  if (status === 'loading') {
    return (
      <section className={s.pagina} aria-busy="true" aria-label="Cargando acceso y puertas">
        {head}
        <V4Skeleton height={288} radius={24} />
        <V4Skeleton height={240} radius={24} />
      </section>
    );
  }

  if (!organizationId) {
    return (
      <section className={s.pagina}>
        <header className={s.cabeza}>
          <div className={s.cabezaTexto}>
            <h1 className={s.titulo}>Acceso y puertas</h1>
          </div>
        </header>
        <V4State title="Falta una organización" icon="lock-simple">
          Inicia sesión con una cuenta de una organización.
        </V4State>
      </section>
    );
  }

  const checkedIn = access?.ticketsCheckedIn ?? 0;
  const sold = access?.ticketsSold ?? 0;
  const shareIn = sold > 0 ? Math.min(100, (checkedIn / sold) * 100) : 0;

  return (
    <section className={s.pagina}>
      {head}

      <div className={s.funciones}>
        <h2 className={s.grupo}>Funciones de hoy</h2>
        {dayEvents === null ? (
          <V4Skeleton height={288} radius={24} />
        ) : dayEvents.length === 0 ? (
          <div className={s.sinFunciones}>
            <p>Hoy no hay funciones. El escáner sigue disponible para cualquier fecha.</p>
            <V4Button variant="primary" as={Link} href="/scanner">
              <V4Icon name="qr-code" size={16} />
              Abrir escáner
            </V4Button>
          </div>
        ) : (
          <ul className={s.lista} aria-label="Funciones de hoy">
            {dayEvents.map((e) => {
              const art = arte.get(e.id);
              return (
                <li
                  key={e.id}
                  className={s.funcion}
                  style={{ ['--v4-ev-h' as string]: matizDeEvento(art?.artwork) }}
                >
                  <div className={s.arte} aria-hidden="true">
                    <EventoArte
                      artwork={art?.artwork}
                      imagen={art?.imagen}
                      variante="web"
                      sizes="(max-width: 720px) 100vw, 760px"
                      ancho={720}
                    />
                  </div>
                  <div className={s.funcionTexto}>
                    <span className={s.hora}>
                      <V4Icon name="clock" size={16} />
                      {whenLabel(e.startsAt, now)}
                    </span>
                    <h3 className={s.funcionTitulo}>{e.title}</h3>
                  </div>
                  <Link
                    href={`/scanner?evento=${encodeURIComponent(e.id)}`}
                    className={s.escanear}
                    aria-label={`Escanear ${e.title}`}
                  >
                    <span>
                      <V4Icon name="qr-code" size={20} />
                      Escanear
                    </span>
                    <span className={s.flecha} aria-hidden="true">
                      <V4Icon name="arrow-right" size={20} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {token
        ? dayEvents?.map((e) => <EntradasEnVivo key={e.id} funcion={e} token={token} />)
        : null}

      <RevisionDePuerta funciones={reviewEvents} token={token} />

      {token && allEvents.length > 0 && hasCapability(role, 'events.manage') ? (
        <PuertasDelEvento funciones={allEvents} token={token} />
      ) : null}

      {accessQ.error ? (
        <V4State
          kind="error"
          title="No se leyeron las zonas"
          action={
            <V4Button variant="secondary" onClick={() => void accessQ.refetch()}>
              <V4Icon name="arrows-clockwise" size={16} />
              Reintentar
            </V4Button>
          }
        >
          {accessQ.error instanceof ApiError
            ? accessQ.error.message
            : 'No hubo respuesta del servidor. Revisa la conexión e inténtalo de nuevo.'}
        </V4State>
      ) : (
        <>
          <section className={s.tarjeta} aria-labelledby="dia-accesos">
            <div className={s.tarjetaCabeza}>
              <h2 className={s.tarjetaTitulo} id="dia-accesos">
                Accesos de la organización
              </h2>
              <span className={s.etiquetaPeriodo}>{range.label}</span>
            </div>
            {!access ? (
              <div className={s.cargando} aria-busy="true" aria-label="Cargando accesos">
                <V4Skeleton height={88} radius={16} />
                <V4Skeleton height={8} radius={8} />
              </div>
            ) : (
              <>
                <dl className={s.cifras}>
                  <div className={s.cifra}>
                    <dt>Entradas</dt>
                    <dd>
                      <span className={s.numero}>{formatCount(access.ticketsCheckedIn)}</span>
                      <span className={s.nota}>Escaneos con éxito en el periodo.</span>
                    </dd>
                  </div>
                  <div className={s.cifra}>
                    <dt>Vendidos</dt>
                    <dd>
                      <span className={s.numero}>{formatCount(access.ticketsSold)}</span>
                      <span className={s.nota}>Boletos vendidos de la organización.</span>
                    </dd>
                  </div>
                  <div className={s.cifra}>
                    <dt>Faltan por entrar</dt>
                    <dd>
                      <span className={s.numero}>{formatCount(access.ticketsNoShow)}</span>
                      <span className={s.nota}>Vendidos que aún no pasan por la puerta.</span>
                    </dd>
                  </div>
                </dl>
                <div className={s.avance}>
                  {sold > 0 ? (
                    <>
                      <div className={s.pista} aria-hidden="true">
                        <div className={s.relleno} style={{ width: `${shareIn}%` }} />
                      </div>
                      <p className={s.avanceTexto}>
                        <b>{formatCount(checkedIn)}</b> de {formatCount(sold)} vendidos ya entraron
                        {checkedIn > 0 ? ` (${formatPercentPoints(shareIn)})` : ''}
                      </p>
                    </>
                  ) : (
                    <p className={s.avanceTexto}>Aún no hay boletos vendidos en la organización.</p>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Sin entradas por puerta no hay nada que contar: la tarjeta no sale. */}
          {accessQ.isPending || rows.length > 0 ? (
            <section className={s.tarjeta} aria-labelledby="dia-zonas">
              <div className={s.tarjetaCabeza}>
                <h2 className={s.tarjetaTitulo} id="dia-zonas">
                  Entradas por puerta
                </h2>
              </div>
              {accessQ.isPending && rows.length === 0 ? (
                <div className={s.cargando} aria-busy="true" aria-label="Cargando zonas">
                  <V4Skeleton height={64} radius={16} />
                  <V4Skeleton height={64} radius={16} />
                </div>
              ) : (
                <ul className={s.zonas} aria-label="Entradas por puerta">
                  {rows.map((row) => (
                    <li
                      key={row.key}
                      className={`${s.zona} ${leader !== null && row.value === leader ? s.zonaLider : ''}`}
                      data-param={row.label || row.key}
                    >
                      <p className={s.zonaNombre}>
                        <b>{row.label || row.key}</b>
                        {row.percentOfTotal != null ? (
                          <small>{formatPercentPoints(row.percentOfTotal)}</small>
                        ) : null}
                      </p>
                      <span className={s.zonaCifra}>{formatCount(row.value)}</span>
                      <span className={s.zonaPista} aria-hidden="true">
                        <span
                          className={s.zonaRelleno}
                          style={{
                            width: `${Math.min(100, Math.max(row.percentOfTotal ?? 0, 2))}%`,
                          }}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </>
      )}

      {dayEvents && dayEvents.length > 0 ? (
        <div className={s.cierre}>
          <V4Button variant="secondary" as={Link} href="/scanner">
            <V4Icon name="qr-code" size={16} />
            Abrir escáner
          </V4Button>
        </div>
      ) : null}
    </section>
  );
}
