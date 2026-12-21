'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutPublishStatusValue, SeatMapData } from '@boletera/shared';
import { NamedStatus, V4Button, V4Icon, V4Skeleton } from '@boletera/ui';
import { SeatMapEditor, type MapValidationState } from '@/components/SeatMapEditor';
import { LayoutPublishPanel } from '@/components/LayoutPublishPanel';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useVenues } from '@/lib/queries/venues';
import {
  applyLayoutTemplate,
  askMapEdit,
  getVenueLayout,
  listEvents,
  publishEvent,
  readVenuePlan,
  saveVenueLayout,
  type VenueLayoutWorkflow,
} from '@/lib/platform-api';
import { CampoSeleccion } from '../../_v5/campos';
import { ApiStateBoundary, useSession } from '../../events/_shared/api-state';
import { NotFound } from '../../events/_ticket/NotFound';
import { eventChoiceLabel, pickDefaultEvent, formatCount } from '../../events/_ticket/read';
import { IconoCubo } from './Iconos';
import { accionesDelPlano } from './plano-acciones';
import s from './plano.module.scss';

const PASOS: { id: LayoutPublishStatusValue; etiqueta: string }[] = [
  { id: 'DRAFT', etiqueta: 'Borrador' },
  { id: 'IN_REVIEW', etiqueta: 'En revisión' },
  { id: 'PUBLISHED', etiqueta: 'Publicado' },
];

function failMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.trim()) {
    // Publicar devuelve 400 con `blockers`: sin listarlos, el promotor solo leía
    // "no cumple los requisitos" y no sabía qué corregir (canales, aforo, mapa…).
    const body = cause instanceof ApiError ? cause.body : null;
    const blockers =
      body && typeof body === 'object' && Array.isArray((body as { blockers?: unknown }).blockers)
        ? (body as { blockers: unknown[] }).blockers
            .map((b) =>
              b && typeof b === 'object' ? String((b as { message?: unknown }).message ?? '') : ''
            )
            .filter(Boolean)
        : [];
    return blockers.length > 0 ? `${cause.message} ${blockers.join(' ')}` : cause.message;
  }
  return 'No se guardó. Revisa la conexión.';
}

export function PlanoPagina() {
  const { id: venueId } = useParams<{ id: string }>();
  const session = useSession();
  const { data: recintos } = useVenues();
  const [map, setMap] = useState<SeatMapData | null>(null);
  const [venueName, setVenueName] = useState('');
  const [events, setEvents] = useState<
    {
      id: string;
      title: string;
      venueId?: string;
      startsAt?: string | null;
      status?: string | null;
    }[]
  >([]);
  const [publishEventId, setPublishEventId] = useState('');
  const [publishMsg, setPublishMsg] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const [workflow, setWorkflow] = useState<VenueLayoutWorkflow | null>(null);
  const [publishStatus, setPublishStatus] = useState<LayoutPublishStatusValue>('DRAFT');
  const [planVersion, setPlanVersion] = useState<number | null>(null);
  const [validation, setValidation] = useState<MapValidationState>({
    ok: true,
    errorCount: 0,
    warningCount: 0,
  });
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const saveRef = useRef<() => Promise<boolean>>(async () => false);
  const token = session.token;
  const puedeEditar = hasCapability(session.role, 'venues.editMap');

  const onValidationChange = useCallback((state: MapValidationState) => {
    setValidation(state);
  }, []);

  const bindSave = useCallback((save: () => Promise<boolean>) => {
    saveRef.current = save;
  }, []);

  const onDirtyChange = useCallback((next: boolean) => {
    setDirty(next);
    if (next) setNotice(null);
  }, []);

  const onSavingChange = useCallback((next: boolean) => {
    setSaving(next);
  }, []);

  const reloadLayout = useCallback(async () => {
    if (!token || !venueId) return;
    const data = await getVenueLayout(token, venueId);
    // Recinto inexistente: el API puede responder sin `layout`; antes quedaba en blanco.
    if (!data?.layout?.mapData) {
      throw new ApiError(404, 'Venue not found', null, `/venues/${venueId}/layout`);
    }
    setMap(data.layout.mapData);
    setVenueName(data.venue?.name ?? 'Recinto');
    if (data.layout.publishStatus) setPublishStatus(data.layout.publishStatus);
    if (typeof data.layout.version === 'number') setPlanVersion(data.layout.version);
  }, [token, venueId]);

  useEffect(() => {
    if (!token || !venueId) return;
    setError(null);
    reloadLayout().catch(setError);
    listEvents(token)
      .then((list) => {
        // Solo fechas que aún se pueden vender: publicar inventario en un evento terminado lo reabriría.
        const filtered = list.filter(
          (e) =>
            (e as { venueId?: string }).venueId === venueId &&
            e.status !== 'COMPLETED' &&
            e.status !== 'CANCELLED'
        );
        setEvents(filtered);
        setPublishEventId(pickDefaultEvent(filtered)?.id ?? '');
      })
      .catch(() => setEvents([]));
  }, [venueId, token, nonce, reloadLayout]);

  const destructiveLocked = useMemo(
    () =>
      Boolean(
        workflow?.salesLocked &&
        (workflow.publishStatus === 'PUBLISHED' || publishStatus === 'PUBLISHED')
      ),
    [workflow, publishStatus]
  );

  const readOnly = publishStatus === 'ARCHIVED';

  const resumen = useMemo(() => {
    if (!map) return null;
    let butacas = 0;
    for (const sec of map.sections) butacas += sec.seats.length;
    return { butacas, secciones: map.sections.length };
  }, [map]);

  async function save() {
    if (saving || readOnly || !dirty) return;
    setActionError(null);
    try {
      const saved = await saveRef.current();
      if (saved) setNotice('Geometría guardada.');
    } catch (cause) {
      setNotice(null);
      setActionError(failMessage(cause));
    }
  }

  async function publishInventory() {
    if (!token || !publishEventId || !validation.ok || publishing) return;
    setPublishMsg(null);
    setActionError(null);
    setPublishing(true);
    try {
      const result = await publishEvent(token, publishEventId);
      setPublishMsg(`${result.totalSeats} boletos en ${result.sections} zonas`);
    } catch (cause) {
      setActionError(failMessage(cause));
    } finally {
      setPublishing(false);
    }
  }

  if (error instanceof ApiError && error.isNotFound) {
    return <NotFound title="No encontramos este recinto" href="/venues" linkLabel="Ver recintos" />;
  }
  if (!error && (session.status === 'loading' || (session.status === 'ready' && !map))) {
    return <Esqueleto />;
  }
  if (session.status !== 'ready' || error || !map || !token) {
    return (
      <ApiStateBoundary
        session={session}
        error={error}
        loading={!map}
        context="abrir el mapa del recinto"
        onRetry={() => setNonce((n) => n + 1)}
        loadingLabel="Cargando el plano."
      >
        <span />
      </ApiStateBoundary>
    );
  }

  const authToken: string = token;
  const version = workflow?.version ?? planVersion;
  const acciones = accionesDelPlano({
    sucio: dirty,
    guardando: saving,
    soloLectura: readOnly,
    puedeEditar,
    fechas: events.length,
    sinErrores: validation.ok,
    fechaElegida: publishEventId,
    publicando: publishing,
  });
  const ciudad = recintos?.find((row) => row.id === venueId)?.city?.trim();
  const indicePaso = PASOS.findIndex((paso) => paso.id === publishStatus);
  const archivado = publishStatus === 'ARCHIVED';

  const estadoCard = (
    <section className={s.estado} aria-label="Estado del plano">
      <div className={s.estadoFila}>
        <div className={s.version}>
          <span className={s.versionEt}>Versión</span>
          <span className={s.versionNum}>{version ?? '—'}</span>
        </div>
        <ol className={s.pasos} aria-label="Etapa del plano">
          {PASOS.map((paso, i) => (
            <li
              key={paso.id}
              className={s.paso}
              data-estado={
                archivado
                  ? 'hecho'
                  : i < indicePaso
                    ? 'hecho'
                    : i === indicePaso
                      ? 'actual'
                      : 'luego'
              }
              aria-current={i === indicePaso ? 'step' : undefined}
            >
              <span className={s.pasoPunto} aria-hidden="true">
                {archivado || i < indicePaso ? <V4Icon name="check" size={12} /> : i + 1}
              </span>
              {paso.etiqueta}
            </li>
          ))}
          {archivado ? (
            <li className={s.paso} data-estado="actual" aria-current="step">
              <span className={s.pasoPunto} aria-hidden="true">
                <V4Icon name="lock-simple" size={12} />
              </span>
              Archivado
            </li>
          ) : null}
        </ol>
        <div className={s.chips}>
          {destructiveLocked ? <span className={s.chipOro}>Con ventas</span> : null}
          {!validation.ok ? (
            <a href="#plano-validacion" className={s.chipMalo}>
              {validation.errorCount} {validation.errorCount === 1 ? 'error' : 'errores'}
            </a>
          ) : validation.warningCount > 0 ? (
            <a href="#plano-validacion" className={s.chipAviso}>
              {validation.warningCount} {validation.warningCount === 1 ? 'aviso' : 'avisos'}
            </a>
          ) : (
            <span className={s.chipBueno}>Sin errores</span>
          )}
        </div>
      </div>
      <div className={s.estadoFila}>
        <ul className={s.leyenda} aria-label="Leyenda del plano">
          <li>
            <NamedStatus status="libre" />
          </li>
          <li>
            <NamedStatus status="apartado" />
          </li>
          <li>
            <NamedStatus status="vendido" />
          </li>
          <li>
            <NamedStatus status="bloqueado" />
          </li>
          <li>
            <NamedStatus status="accesible" />
          </li>
        </ul>
        <div className={s.flujo}>
          {events.length > 1 ? (
            <CampoSeleccion
              etiqueta="Publicar en"
              className={s.evento}
              value={publishEventId}
              onChange={(e) => {
                setPublishEventId(e.target.value);
                setPublishMsg(null);
              }}
            >
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {eventChoiceLabel(event)}
                </option>
              ))}
            </CampoSeleccion>
          ) : null}
          <LayoutPublishPanel
            hideStatus
            venueId={venueId}
            token={authToken}
            validationOk={validation.ok}
            validationErrorCount={validation.errorCount}
            onWorkflowChange={(next) => {
              setWorkflow(next);
              setPublishStatus(next.publishStatus);
            }}
            onMapReload={() => void reloadLayout()}
          />
        </div>
      </div>
    </section>
  );

  return (
    <div className={s.pagina}>
      <nav className={s.migas} aria-label="Dónde estás">
        <Link href="/venues">Recintos</Link>
        <V4Icon name="caret-right" size={14} />
        <Link href={`/venues/${venueId}`}>{venueName || 'Recinto'}</Link>
      </nav>

      <header className={s.cabeza}>
        <div className={s.cabezaTexto}>
          <h1 className={s.titulo}>Plano de butacas</h1>
          <p className={s.sub}>
            {[
              venueName,
              ciudad,
              resumen && resumen.butacas > 0
                ? `${formatCount(resumen.butacas)} butacas en ${formatCount(resumen.secciones)} ${resumen.secciones === 1 ? 'sección' : 'secciones'}`
                : 'Plano todavía sin butacas',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className={s.acciones}>
          <V4Button as={Link} href={`/venues/${venueId}/3d?v=${layoutVersion}`}>
            <IconoCubo size={18} />
            Vista 3D
          </V4Button>
          <V4Button
            variant="secondary"
            disabled={acciones.guardarDeshabilitado}
            onClick={() => void save()}
          >
            <V4Icon name="check" size={18} />
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </V4Button>
          {acciones.publicarVisible ? (
            <V4Button
              variant="primary"
              disabled={acciones.publicarDeshabilitado}
              title={acciones.motivoPublicar ?? undefined}
              onClick={() => void publishInventory()}
            >
              {publishing ? 'Publicando…' : 'Publicar inventario'}
            </V4Button>
          ) : null}
        </div>
      </header>

      {publishMsg || (notice && !dirty) || actionError ? (
        <div className={s.avisos} aria-live="polite">
          {publishMsg ? <p className={s.avisoOk}>{publishMsg}</p> : null}
          {notice && !dirty ? <p className={s.avisoOk}>{notice}</p> : null}
          {actionError ? (
            <p className={s.avisoError} role="alert">
              {actionError}
            </p>
          ) : null}
        </div>
      ) : null}

      <SeatMapEditor
        initial={map}
        venueId={venueId}
        publishStatus={publishStatus}
        destructiveLocked={destructiveLocked}
        readOnly={readOnly}
        hideSaveButton
        statusSlot={estadoCard}
        getAuthToken={() => authToken}
        onValidationChange={onValidationChange}
        onBindSave={bindSave}
        onDirtyChange={onDirtyChange}
        onSavingChange={onSavingChange}
        onSave={async (mapData) => {
          await saveVenueLayout(authToken, venueId, mapData);
          await reloadLayout();
          setLayoutVersion((current) => current + 1);
        }}
        onApplyTemplate={
          readOnly || destructiveLocked
            ? undefined
            : async (template) => {
                const result = await applyLayoutTemplate(authToken, venueId, template);
                setMap(result.layout.mapData);
                return result.layout.mapData;
              }
        }
        onReadPlan={
          readOnly || destructiveLocked
            ? undefined
            : async (input: { file: string; capacity: number; notes: string }) =>
                (await readVenuePlan(authToken, venueId, input)).mapData
        }
        onAskEdit={
          readOnly || destructiveLocked
            ? undefined
            : (input) => askMapEdit(authToken, venueId, input)
        }
      />
    </div>
  );
}

function Esqueleto() {
  return (
    <div className={s.pagina} aria-busy="true">
      <V4Skeleton height={20} width={220} radius={8} />
      <V4Skeleton height={44} width={360} radius={12} />
      <V4Skeleton height={96} radius={24} />
      <V4Skeleton height={520} radius={24} />
    </div>
  );
}
