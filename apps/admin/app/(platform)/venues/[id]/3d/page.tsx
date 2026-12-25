'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { flatSeats, normalizeSeatMap } from '@boletera/venue-engine';
import type { LayoutPublishStatusValue } from '@boletera/shared';
import type { SeatMapData } from '@boletera/shared';
import { getVenueLayout } from '@/lib/platform-api';
import { ApiStateBoundary, useSession } from '../../../events/_shared/api-state';
import { AdminFrame } from '../../../events/_ticket/AdminFrame';
import frame from '../../../events/_ticket/frame.module.scss';
import styles from './venue-3d.module.scss';

/** Mientras bajan el visor y sus texturas: antes la pantalla se quedaba en blanco varios segundos. */
function Cargando3D() {
  return (
    <p className={styles.aviso} role="status">
      Cargando la vista 3D…
    </p>
  );
}

const Venue3DViewer = dynamic(() => import('@boletera/venue-3d').then((m) => m.Venue3DViewer), {
  ssr: false,
  loading: Cargando3D,
});

const STATUS_LABEL: Record<LayoutPublishStatusValue, string> = {
  DRAFT: 'Borrador',
  IN_REVIEW: 'En revisión',
  PUBLISHED: 'Publicado',
  ARCHIVED: 'Archivado',
};

export default function Venue3DPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Venue3DBody />
      </AdminFrame>
    </Suspense>
  );
}

function Venue3DBody() {
  const { id: venueId } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const layoutVersionParam = searchParams.get('v') ?? '0';
  const [mapData, setMapData] = useState<SeatMapData | null>(null);
  const [venueName, setVenueName] = useState('');
  const [publishStatus, setPublishStatus] = useState<LayoutPublishStatusValue>('DRAFT');
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  // Igual que la tienda: en el teléfono el visor va ligero, y si el navegador le quita la memoria se dice.
  const [telefono, setTelefono] = useState(false);
  const [sinMemoria, setSinMemoria] = useState(false);
  useEffect(
    () => setTelefono(window.matchMedia('(pointer: coarse) and (max-width: 760px)').matches),
    []
  );
  const session = useSession();
  const token = session.token;

  useEffect(() => {
    if (!token || !venueId) return;
    setError(null);
    getVenueLayout(token, venueId)
      .then((data) => {
        setMapData(data.layout.mapData);
        setVenueName(data.venue?.name ?? 'Recinto');
        if (data.layout.publishStatus) setPublishStatus(data.layout.publishStatus);
      })
      .catch(setError);
  }, [venueId, token, nonce, layoutVersionParam]);

  const normalized = useMemo(() => (mapData ? normalizeSeatMap(mapData) : null), [mapData]);
  const seats = useMemo(() => {
    if (!normalized) return [];
    return flatSeats(normalized).map((seat) => ({
      id: seat.id,
      label: seat.label,
      x: seat.x,
      y: seat.y,
      z: seat.position?.y ?? seat.elevation ?? 0,
      section: seat.sectionName,
      row: seat.row,
      color: seat.sectionColor,
      rotation: seat.rotation,
      elevation: seat.elevation,
      position: seat.position,
      rotation3d: seat.rotation3d,
      coord3d: seat.coord3d,
      visibility: seat.visibility,
      status: seat.visibility?.blocked ? ('blocked' as const) : ('available' as const),
      levelId: seat.levelId,
    }));
  }, [normalized]);

  if (session.status !== 'ready' || error || !mapData || !token) {
    return (
      <ApiStateBoundary
        session={session}
        error={error}
        loading={!mapData}
        context="cargar el mapa del recinto"
        onRetry={() => setNonce((n) => n + 1)}
        loadingLabel="Cargando recinto…"
      >
        <span />
      </ApiStateBoundary>
    );
  }

  return (
    <section>
      <header className={frame.pageHead} style={{ marginBottom: 24 }}>
        <div className={frame.sectionHead}>
          <h1 className={frame.placeTitle}>{venueName}</h1>
          <p className={frame.kpiNote}>
            <span className={frame.chipGold}>Vista 3D</span>
            <span>{STATUS_LABEL[publishStatus]}</span>
            {layoutVersionParam !== '0' ? <span>v{layoutVersionParam}</span> : null}
          </p>
        </div>
        <div className={frame.toolbar} style={{ alignItems: 'center' }}>
          <Link href="/venues" className={frame.ghostLink}>
            Recintos
          </Link>
          <Link href={`/venues/${venueId}/map`} className={frame.goldLink}>
            Editar plano
          </Link>
        </div>
      </header>

      {seats.length === 0 ? (
        <div className={frame.empty}>
          <p className={frame.emptyTitle}>Este plano aún no tiene asientos</p>
          <p className={frame.quiet}>Agrega secciones o una plantilla en el editor.</p>
          <Link href={`/venues/${venueId}/map`} className={frame.goldLink}>
            Abrir editor
          </Link>
        </div>
      ) : sinMemoria ? (
        <div className={styles.aviso} role="alert">
          <p>El navegador se quedó sin memoria para dibujar el 3D.</p>
          <button type="button" className={frame.ghostLink} onClick={() => setSinMemoria(false)}>
            Intentar de nuevo
          </button>
        </div>
      ) : (
        <div className={styles.viewer}>
          <Venue3DViewer
            mode="orbit"
            seats={seats}
            height={telefono ? 440 : 620}
            ligero={telefono}
            onSinMemoria={() => setSinMemoria(true)}
            stage={normalized?.venue?.stage}
            aisles={normalized?.venue?.aisles}
            obstacles={normalized?.venue?.obstacles}
            stairs={normalized?.venue?.stairs}
            exits={normalized?.venue?.exits}
            furniture={normalized?.venue?.furniture}
            focusPoints={normalized?.venue?.focusPoints}
            levels={normalized?.venue?.levels}
            mapData={normalized}
          />
        </div>
      )}
    </section>
  );
}
