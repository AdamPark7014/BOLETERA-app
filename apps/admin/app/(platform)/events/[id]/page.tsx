'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BlackTicketRoot, V4Button, V4Skeleton, V4State } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { getChannelHealth, getEventHub, type EventHub } from '@/lib/platform-api';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../_shared/api-state';
import { AdminFrame, useAdminFrame } from '../_ticket/AdminFrame';
import { AgendaSection } from '../_ticket/AgendaSection';
import { NotFound } from '../_ticket/NotFound';
import { ChannelsSection } from '../_ticket/ChannelsSection';
import { HistorySection } from '../_ticket/HistorySection';
import { readHistory } from '../_ticket/history';
import { ApartadosSection } from '../_ticket/ApartadosSection';
import { ComplianceSection } from '../_ticket/ComplianceSection';
import { OnsaleOpsSection } from '../_ticket/OnsaleOpsSection';
import { ZonesSection } from '../_ticket/ZonesSection';
import { asRecord, formatWhen, readString, statusLabel } from '../_ticket/read';
import { NumbersSection } from '../_ticket/NumbersSection';
import { PromotersSection } from '../_ticket/PromotersSection';
import { ResumenV5 } from '../_v5/ResumenV5';
import { CabezaEventoV5 } from '../_v5/CabezaEventoV5';
import { PreciosSeccion } from '../_precios/PreciosSeccion';
import { FasesSeccion } from '../../_listas/fases/FasesSeccion';
import { PRECIOS_NUEVOS, SECCIONES_EVENTO_V5 } from '../../_v5/rutas';
import styles from '../_ticket/frame.module.scss';

export default function EventHubPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <EventBody />
      </AdminFrame>
    </Suspense>
  );
}

function EventBody() {
  const { id } = useParams<{ id: string }>();
  const frame = useAdminFrame();
  const session = useSession();
  const [hub, setHub] = useState<EventHub | null>(null);
  const [health, setHealth] = useState<unknown>(null);
  const [healthState, setHealthState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const token = session.token;
  const canManage = hasCapability(session.role, 'events.manage');
  const canChannels = hasCapability(session.role, 'marketing.manage');
  const canInventory = hasCapability(session.role, 'inventory.operate');

  useEffect(() => {
    if (!token || !id) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setHealthState('loading');
    setError(null);
    getEventHub(token, id)
      .then((data) => {
        if (!alive) return;
        setHub(data);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    getChannelHealth(token, id)
      .then((data) => {
        if (!alive) return;
        setHealth(data);
        setHealthState('ready');
      })
      .catch(() => {
        if (!alive) return;
        setHealth(null);
        setHealthState('error');
      });
    return () => {
      alive = false;
    };
  }, [id, token, session.status, nonce]);

  const missing = error instanceof ApiError && error.isNotFound;
  const markEventMissing = frame.markEventMissing;
  // Del archivo no hay nada que vender ni operar: sin órdenes, precios ni puertas en el menú.
  const history = readHistory(hub?.metadata);
  const archived = history != null;
  useEffect(() => {
    if ((missing || archived) && id) markEventMissing?.(id);
  }, [missing, archived, id, markEventMissing]);

  // El resumen del evento ya va en el lenguaje v5 (marco claro): sus estados también.
  const esV5 = SECCIONES_EVENTO_V5.includes(frame.section);
  if (session.status === 'anonymous') {
    if (!esV5) return <AnonymousView />;
    return (
      <V4State
        title="Necesitas iniciar sesión"
        icon="lock-simple"
        action={
          <V4Button as={Link} href="/login" variant="primary">
            Iniciar sesión
          </V4Button>
        }
      >
        No hay una sesión válida en este navegador, o la que había ya venció.
      </V4State>
    );
  }
  if (session.status === 'no-org') {
    if (!esV5) return <NoOrgView />;
    return (
      <V4State title="Tu usuario no tiene organización asignada" icon="users">
        Pide a un administrador que te invite a la organización correcta.
      </V4State>
    );
  }
  if (missing) {
    if (!esV5) {
      return <NotFound title="No encontramos este evento" href="/events" linkLabel="Ver eventos" />;
    }
    return (
      <V4State
        title="No encontramos este evento"
        icon="calendar-blank"
        action={
          <V4Button as={Link} href="/events" variant="primary">
            Ver eventos
          </V4Button>
        }
      >
        Puede que se haya eliminado o que el enlace esté mal.
      </V4State>
    );
  }
  if (error) {
    if (!esV5) {
      return (
        <ApiErrorView
          error={error}
          context="abrir el evento"
          onRetry={() => setNonce((current) => current + 1)}
        />
      );
    }
    const sinPermiso = error instanceof ApiError && error.isForbidden && !error.isOrgDenied;
    return (
      <V4State
        kind="error"
        title={sinPermiso ? 'Tu rol no puede abrir este evento' : 'No se pudo abrir el evento'}
        icon={sinPermiso ? 'lock-simple' : 'warning'}
        action={
          sinPermiso ? (
            <V4Button as={Link} href="/events" variant="secondary">
              Ver eventos
            </V4Button>
          ) : (
            <V4Button variant="primary" onClick={() => setNonce((current) => current + 1)}>
              Reintentar
            </V4Button>
          )
        }
      >
        {sinPermiso
          ? 'Pide a un administrador el permiso para ver los eventos.'
          : 'Revisa tu conexión e inténtalo de nuevo.'}
      </V4State>
    );
  }
  if (loading || !hub || !token || !id) {
    if (esV5) {
      return (
        <div
          style={{ display: 'grid', gap: 20 }}
          aria-busy="true"
          aria-label="Cargando evento"
          role="status"
        >
          <V4Skeleton height={20} radius={8} />
          <V4Skeleton height={340} radius={30} />
          <V4Skeleton height={48} radius={12} />
          <V4Skeleton height={380} radius={22} />
        </div>
      );
    }
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando evento">
        <div className={styles.skeleton} style={{ height: 72 }} />
        <div className={styles.skeleton} style={{ height: 120 }} />
        <div className={styles.skeleton} style={{ height: 360 }} />
      </div>
    );
  }

  const renderSection = (): ReactNode => {
    if (frame.section === 'agenda') return <AgendaSection event={hub.event} />;
    if (frame.section === 'numeros') return <NumbersSection eventId={id} token={token} />;
    if (frame.section === 'promotores') return <PromotersSection eventId={id} token={token} />;
    if (frame.section === 'zonas' && !PRECIOS_NUEVOS) {
      return (
        <ZonesSection
          eventId={id}
          event={hub.event}
          token={token}
          canWrite={canManage}
          onSaved={() => setNonce((current) => current + 1)}
        />
      );
    }
    if (frame.section === 'zonas') {
      return (
        <CabezaEventoV5
          event={hub.event}
          hub={hub}
          eventId={id}
          token={token}
          role={session.role}
          activa="zonas"
        >
          <PreciosSeccion eventId={id} event={hub.event} token={token} canWrite={canManage} />
        </CabezaEventoV5>
      );
    }
    if (frame.section === 'fases') {
      return (
        <CabezaEventoV5
          event={hub.event}
          hub={hub}
          eventId={id}
          token={token}
          role={session.role}
          activa="fases"
        >
          <FasesSeccion eventId={id} event={hub.event} token={token} canWrite={canManage} />
        </CabezaEventoV5>
      );
    }
    if (frame.section === 'canales') {
      if (healthState === 'loading') {
        return (
          <section>
            <header className={styles.sectionHead}>
              <h1 className={styles.sectionTitle}>Canales</h1>
              <p className={styles.quiet}>Cargando canales.</p>
            </header>
          </section>
        );
      }
      return (
        <ChannelsSection
          eventId={id}
          metadata={hub.metadata}
          health={health}
          healthNote={
            healthState === 'error'
              ? 'No se leyó la salud de canales. Se muestran los que ya están guardados.'
              : null
          }
          token={token}
          canWrite={canChannels}
          onSaved={() => setNonce((current) => current + 1)}
        />
      );
    }
    if (frame.section === 'apartados') {
      return (
        <ApartadosSection
          eventId={id}
          event={hub.event}
          token={token}
          role={session.role}
          canOperate={canInventory}
        />
      );
    }
    if (frame.section === 'operacion') {
      return <OnsaleOpsSection eventId={id} token={token} canWrite={canManage} />;
    }
    if (frame.section === 'cumplimiento') {
      return <ComplianceSection eventId={id} token={token} canPublish={canManage} />;
    }
    if (frame.section !== 'evento') {
      return (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Esta sección no existe</p>
          <p className={styles.quiet}>Vuelve al resumen del evento.</p>
          <Link href={`/events/${id}`} className={styles.ghostLink}>
            Ir al resumen
          </Link>
        </div>
      );
    }
    // El archivo del evento aún usa el sistema anterior: va en su propia isla oscura dentro del marco claro.
    if (history) {
      return (
        <BlackTicketRoot density="admin">
          <div style={{ background: '#0b0b0d', borderRadius: 22, padding: 24 }}>
            <HistorySection event={hub.event} eventId={id} history={history} />
          </div>
        </BlackTicketRoot>
      );
    }
    return <ResumenV5 event={hub.event} hub={hub} eventId={id} token={token} role={session.role} />;
  };

  // Cada sección menos el resumen dice de qué evento es: antes "Zonas y precios" no nombraba el evento.
  if (SECCIONES_EVENTO_V5.includes(frame.section)) return renderSection();
  return (
    <>
      <EventContext event={hub.event} eventId={id} />
      {renderSection()}
    </>
  );
}

/** Renglón fijo con el nombre, la fecha y el estado del evento sobre las secciones del menú «Este evento». */
function EventContext({ event, eventId }: { event: unknown; eventId: string }) {
  const row = asRecord(event);
  const venue = asRecord(row.venue);
  const zone = readString(row.timezone) ?? 'America/Mexico_City';
  const title = readString(row.title) ?? 'Evento';
  const meta = [formatWhen(row.startsAt, zone), readString(venue.name)].filter(Boolean).join(' · ');
  return (
    <p className={styles.eventContext}>
      <Link href={`/events/${eventId}`} className={styles.eventContextLink}>
        ‹ {title}
      </Link>
      <span className={styles.eventContextMeta}>
        {meta ? `${meta} · ` : ''}
        {statusLabel(row.status)}
      </span>
    </p>
  );
}
