'use client';

import { friendlyError } from '@/lib/errors';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Venue3DViewerProps } from '@boletera/venue-3d';
import {
  calculateSightlines,
  normalizeSeatMap,
  projectTo2D,
  resolveGeometry,
  sightlineHeatColor,
  priceHeatColor,
  buildEgressPathOverlays,
} from '@boletera/venue-engine';
import { loadSeatStatuses, subscribeInventory } from '@/lib/inventory';
import { formatNumber } from '@boletera/ui';
import styles from './PosSeatMap.module.scss';

type HeatMode = 'off' | 'price' | 'view';

/** Un tono por escalón de precio, del más caro al más barato (los mismos de la tienda). */
const PRICE_TIERS = [
  '#E58A9A',
  '#B79BE8',
  '#73ABE3',
  '#5CC3AE',
  '#A6CB78',
  '#E0B07A',
  '#9FB0C2',
  '#D08FC6',
];
/** Lugar ocupado: gris apagado. El color queda solo para lo que se puede vender. */
const TAKEN = '#3A3A40';
const MIN_SCALE = 0.2;
const MAX_SCALE = 9;

/** Sólo AVAILABLE se puede vender. Todo lo demás (SOLD, USED, TRANSFERRED,
 *  RESOLD, REFUNDED, EXPIRED) es lugar ocupado desde la ventanilla. */
function isSellable(status: string | undefined): boolean {
  return !status || status === 'available';
}

export type PosMapData = {
  version?: number;
  sections?: {
    id?: string;
    name?: string;
    slug?: string;
    zone?: string;
    color?: string;
    seats?: { id: string; label?: string; x: number; y: number; rotation?: number }[];
  }[];
  viewport?: { minX?: number; minY?: number; width?: number; height?: number };
};

export function PosSeatMap({
  eventId,
  mapData,
  selected,
  onToggle,
  offers = [],
}: {
  eventId: string;
  mapData: PosMapData | null;
  selected: string[];
  /** `offerId` es la oferta de la sección del asiento (si se pudo resolver). */
  onToggle: (seatId: string, offerId?: string) => void;
  offers?: { id: string; zone: string; name?: string; basePrice: string | number }[];
}) {
  const [statusBySeat, setStatusBySeat] = useState<Record<string, string>>({});
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);
  /** Hasta que llega el primer barrido no se sabe qué lugares están vendidos: no se deja elegir ninguno. */
  const [statusReady, setStatusReady] = useState(false);
  const [sweepTry, setSweepTry] = useState(0);
  const [levelFilter, setLevelFilter] = useState<string | 'ALL'>('ALL');
  const [heatMode, setHeatMode] = useState<HeatMode>('off');
  const [showEgress, setShowEgress] = useState(false);
  const [priceCap, setPriceCap] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [big, setBig] = useState(false);
  const [view3d, setView3d] = useState(false);
  const [Viewer3D, setViewer3D] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [viewer3dError, setViewer3dError] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(
    null
  );
  const justDragged = useRef(false);

  const map = useMemo(() => normalizeSeatMap(mapData ?? { sections: [] }), [mapData]);
  const scene = useMemo(() => resolveGeometry(map), [map]);
  const projected = useMemo(() => projectTo2D(scene), [scene]);
  const bounds = useMemo(() => projected.bounds, [projected.bounds]);
  const tones = useMemo(() => {
    const prices = [...new Set(offers.map((o) => Number(o.basePrice) || 0))].sort((a, b) => b - a);
    const byOffer = new Map<string, string>();
    offers.forEach((o, i) => {
      const tier = prices.length > 1 ? prices.indexOf(Number(o.basePrice) || 0) : i;
      byOffer.set(o.id, PRICE_TIERS[tier % PRICE_TIERS.length]);
    });
    return byOffer;
  }, [offers]);

  const seats = useMemo(() => {
    return projected.seats.map((s) => {
      const section = map.sections.find((sec) => sec.id === s.sectionId);
      const offer =
        offers.find(
          (o) =>
            o.zone.toLowerCase() === (section?.slug ?? '').toLowerCase() ||
            o.zone.toLowerCase() === (section?.name ?? '').toLowerCase()
        ) ?? null;
      return {
        ...s,
        sectionName: section?.name ?? s.sectionId,
        sectionColor: (offer && tones.get(offer.id)) || s.color || section?.color || '#73ABE3',
        price: offer ? Number(offer.basePrice) : undefined,
        offerId: offer?.id,
      };
    });
  }, [projected.seats, map.sections, offers, tones]);

  const levels = useMemo(() => {
    const list = [...(map.venue?.levels ?? [])];
    list.sort((a, b) => a.zIndex - b.zIndex);
    return list;
  }, [map.venue?.levels]);

  const visibleSeats = useMemo(() => {
    if (levelFilter === 'ALL') return seats;
    return seats.filter((s) => (s.levelId ?? '') === levelFilter);
  }, [seats, levelFilter]);

  const priceRange = useMemo(() => {
    const prices = visibleSeats
      .map((s) => s.price)
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0);
    if (!prices.length) return { min: 0, max: 0 };
    return { min: Math.min(...prices), max: Math.max(...prices) };
  }, [visibleSeats]);

  useEffect(() => {
    if (priceCap == null && priceRange.max > 0) setPriceCap(priceRange.max);
  }, [priceRange.max, priceCap]);

  const sightlineBySeat = useMemo(() => {
    if (heatMode !== 'view') return null;
    const result = calculateSightlines(scene, {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
    return new Map(result.scores.map((s) => [s.seatId, s.score]));
  }, [heatMode, scene, levelFilter]);

  function toggleHeat(mode: Exclude<HeatMode, 'off'>) {
    setHeatMode((cur) => (cur === mode ? 'off' : mode));
  }

  const egressOverlay = useMemo(() => {
    if (!showEgress) return null;
    return buildEgressPathOverlays(scene, {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
  }, [showEgress, scene, levelFilter]);

  const highlightEgressSectionId = useMemo(() => {
    if (!egressOverlay?.paths.length) return null;
    if (selected.length) {
      const seat = seats.find((s) => s.id === selected[0]);
      if (seat?.sectionId) return seat.sectionId;
    }
    return egressOverlay.paths[0]?.sectionId ?? null;
  }, [egressOverlay, selected, seats]);

  const counts = useMemo(() => {
    let available = 0;
    let held = 0;
    let sold = 0;
    for (const s of visibleSeats) {
      const st = statusBySeat[s.id];
      if (st === 'held') held += 1;
      else if (!isSellable(st)) sold += 1;
      else available += 1;
    }
    return { available, held, sold, total: visibleSeats.length };
  }, [visibleSeats, statusBySeat]);

  /** Encuadra lo que se ve (el nivel elegido o todo) al tamaño del recuadro. */
  const fit = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !visibleSeats.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of visibleSeats) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    const w = Math.max(maxX - minX + 28, 40);
    const h = Math.max(maxY - minY + 60, 40);
    const vw = el.clientWidth - 24;
    const vh = el.clientHeight - 56;
    if (vw <= 0 || vh <= 0) return;
    const next = Math.min(vw / w, vh / h, 4);
    setScale(next);
    setTx(el.clientWidth / 2 - ((minX + maxX) / 2) * next);
    setTy(36 + vh / 2 - ((minY + maxY) / 2 - 8) * next);
  }, [visibleSeats]);

  useEffect(() => {
    if (view3d) return undefined;
    fit();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, big, view3d]);

  function zoomBy(factor: number, cx?: number, cy?: number) {
    const el = viewportRef.current;
    if (!el) return;
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    setScale((cur) => {
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cur * factor));
      const k = next / cur;
      setTx((t) => px - (px - t) * k);
      setTy((t) => py - (py - t) * k);
      return next;
    });
  }

  // La rueda acerca donde está el cursor. Se registra a mano para poder frenar el scroll de la página.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || view3d) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [view3d, big]);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, tx, ty, moved: false };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    d.moved = true;
    setTx(d.tx + dx);
    setTy(d.ty + dy);
  }
  function onPointerUp() {
    // Si hubo arrastre, el clic que sigue no debe elegir el asiento que quedó debajo.
    justDragged.current = Boolean(drag.current?.moved);
    drag.current = null;
    if (justDragged.current) setTimeout(() => (justDragged.current = false), 0);
  }

  useEffect(() => {
    if (!big) return undefined;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setBig(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [big]);

  useEffect(() => {
    if (!view3d || Viewer3D || viewer3dError) return undefined;
    let cancelled = false;
    import('@boletera/venue-3d')
      .then((m) => {
        if (!cancelled) setViewer3D(() => m.Venue3DViewer);
      })
      .catch(() => {
        if (cancelled) return;
        setViewer3dError(true);
        setView3d(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view3d, Viewer3D, viewer3dError]);

  // Alto del visor 3D: lo que queda de pantalla, igual que el plano.
  const [winH, setWinH] = useState(800);
  useEffect(() => {
    const read = () => setWinH(window.innerHeight);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  // La vista 3D trae sus propias dos filas de botones encima del lienzo: se descuentan para que quepa entera.
  const viewerHeight = big ? Math.max(420, winH - 270) : Math.max(320, Math.min(900, winH - 430));

  const seats3d = useMemo(() => {
    if (!view3d) return [];
    const flat = map.sections.flatMap((sec) => sec.seats.map((seat) => ({ seat, sec })));
    const byId = new Map(seats.map((s) => [s.id, s]));
    return flat.map(({ seat, sec }) => {
      const mine = byId.get(seat.id);
      const st = statusBySeat[seat.id];
      return {
        id: seat.id,
        label: seat.label,
        x: seat.x,
        y: seat.y,
        z: seat.position?.y ?? seat.elevation ?? 0,
        rotation: seat.rotation ?? 0,
        row: seat.row,
        elevation: seat.elevation,
        position: seat.position,
        rotation3d: seat.rotation3d,
        coord3d: seat.coord3d,
        visibility: seat.visibility,
        metadata: seat.metadata,
        section: sec.name,
        color: mine?.sectionColor ?? sec.color ?? '#73ABE3',
        price: mine?.price,
        levelId: seat.levelId ?? sec.levelId,
        status: seat.visibility?.blocked
          ? ('blocked' as const)
          : st === 'held'
            ? ('held' as const)
            : isSellable(st)
              ? ('available' as const)
              : ('sold' as const),
      };
    });
  }, [view3d, map.sections, seats, statusBySeat]);

  /**
   * Estado por butaca contra el contrato nuevo.
   *
   * `availability` ya NO trae `tickets[]` — leerlo dejaba `statusBySeat` vacío y
   * el mapa pintaba TODO como libre, así que la ventanilla ofrecía asientos ya
   * vendidos. Ahora: barrido inicial paginado por `/seats` y, a partir de ahí,
   * DELTAS por SSE. Sólo se rebarre si el productor avisa de `truncated`.
   */
  useEffect(() => {
    if (!eventId) return undefined;
    const signal = { cancelled: false };
    if (sweepTry === 0) {
      // Otra función: lo que se sabía de la anterior no vale.
      setStatusReady(false);
      setStatusBySeat({});
    }

    const sweep = () => {
      loadSeatStatuses(eventId, signal)
        .then((statuses) => {
          if (signal.cancelled) return;
          setStatusBySeat(statuses);
          setStatusReady(true);
          setConnError(null);
        })
        .catch((err: unknown) => {
          if (!signal.cancelled) {
            setConnError(friendlyError(err, 'No se pudo cargar la disponibilidad del plano.'));
          }
        });
    };

    sweep();

    const unsubscribe = subscribeInventory(eventId, {
      onLive: setLive,
      onTruncated: sweep,
      onDelta: (delta) => {
        if (signal.cancelled) return;
        setStatusBySeat((prev) => {
          const next = { ...prev };
          for (const change of delta.changes) {
            if (change.seatId) next[change.seatId] = change.status.toLowerCase();
          }
          return next;
        });
      },
    });

    // Red de seguridad si el SSE no llega a establecerse (proxy, CORS, PWA):
    // un barrido cada 30 s cuesta bastante menos que vender un lugar ocupado.
    const poll = setInterval(sweep, 30000);

    return () => {
      signal.cancelled = true;
      unsubscribe();
      clearInterval(poll);
    };
  }, [eventId, sweepTry]);

  function seatFill(seatId: string, color: string) {
    const st = statusBySeat[seatId];
    if (selected.includes(seatId)) return '#FFFFFF';
    if (st === 'held') return '#1B1B1E';
    if (!isSellable(st)) return TAKEN;
    return color;
  }

  function onKeyDown(
    e: KeyboardEvent,
    seatId: string,
    disabled: boolean,
    offerId: string | undefined
  ) {
    if (disabled) return;
    // Enter sobre un asiento YA elegido no lo suelta: sigue hasta el atajo
    // global «Enter → Cobrar». Antes, clic en el asiento (queda con el foco) y
    // Enter para cobrar lo deseleccionaba y dejaba el cobro en $0.00.
    // Espacio alterna siempre; Enter sólo elige.
    if (e.key === 'Enter' && selected.includes(seatId)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Que el atajo global no procese la misma tecla además del asiento.
      e.stopPropagation();
      onToggle(seatId, offerId);
    }
  }

  if (!seats.length) {
    return <p className={styles.empty}>Sin mapa — usa venta por zona.</p>;
  }

  const focused = seats.find((s) => s.id === focusedId);

  return (
    <div className={big ? `${styles.wrap} ${styles.wrapBig}` : styles.wrap}>
      {connError && (
        <p className={styles.connError} role="alert">
          <span>
            {connError}
            {statusReady ? '' : ' Sin esos datos no se puede elegir lugar.'}
          </span>
          <button type="button" onClick={() => setSweepTry((n) => n + 1)}>
            Reintentar
          </button>
        </p>
      )}
      {!statusReady && !connError && (
        <p className={styles.connNote} role="status">
          Cargando lugares disponibles…
        </p>
      )}
      <div className={styles.toolbar}>
        <div className={styles.viewSwitch} role="group" aria-label="Vista del recinto">
          <button type="button" aria-pressed={!view3d} onClick={() => setView3d(false)}>
            Plano
          </button>
          <button
            type="button"
            aria-pressed={view3d}
            disabled={viewer3dError}
            onClick={() => setView3d(true)}
          >
            Vista 3D
          </button>
          <button type="button" aria-pressed={big} onClick={() => setBig((v) => !v)}>
            {big ? 'Cerrar' : 'Ampliar'}
          </button>
        </div>
        {!view3d && levels.length > 0 && (
          <div className={styles.levelBar} role="toolbar" aria-label="Niveles">
            <button
              type="button"
              className={levelFilter === 'ALL' ? styles.levelActive : styles.levelBtn}
              onClick={() => setLevelFilter('ALL')}
            >
              Todos
            </button>
            {levels.map((lv) => (
              <button
                key={lv.id}
                type="button"
                className={levelFilter === lv.id ? styles.levelActive : styles.levelBtn}
                onClick={() => setLevelFilter(lv.id)}
              >
                {lv.name}
              </button>
            ))}
          </div>
        )}
        {!view3d && (
          <>
            {priceRange.max > 0 ? (
              <button
                type="button"
                className={heatMode === 'price' ? styles.levelActive : styles.levelBtn}
                onClick={() => toggleHeat('price')}
                aria-pressed={heatMode === 'price'}
                title="Colorea asientos por precio de oferta"
              >
                Precio
              </button>
            ) : null}
            <button
              type="button"
              className={heatMode === 'view' ? styles.levelActive : styles.levelBtn}
              onClick={() => toggleHeat('view')}
              aria-pressed={heatMode === 'view'}
              title="Colorea asientos por calidad de vista"
            >
              Vista
            </button>
            {projected.aisles.length || projected.exits.length || projected.stairs.length ? (
              <button
                type="button"
                className={showEgress ? styles.levelActive : styles.levelBtn}
                onClick={() => setShowEgress((v) => !v)}
                aria-pressed={showEgress}
                aria-controls="pos-egress-legend pos-egress-status"
                title="Rutas de salida por sección"
              >
                Salidas
              </button>
            ) : null}
          </>
        )}
      </div>

      {heatMode === 'price' && priceRange.max > 0 && (
        <div className={styles.priceHeatPanel}>
          <div className={styles.viewHeatBar} aria-hidden>
            <span>${formatNumber(priceRange.min, 0)}</span>
            <div className={styles.priceHeatScale} />
            <span>${formatNumber(priceRange.max, 0)}</span>
          </div>
          {priceRange.max > priceRange.min && (
            <label className={styles.priceFilter}>
              Máx. ${formatNumber((priceCap ?? priceRange.max) || 0, 0)}
              <input
                type="range"
                min={priceRange.min}
                max={priceRange.max}
                step={Math.max(1, Math.round((priceRange.max - priceRange.min) / 20))}
                value={priceCap ?? priceRange.max}
                onChange={(e) => setPriceCap(Number(e.target.value))}
                aria-label="Precio máximo"
              />
            </label>
          )}
        </div>
      )}
      {heatMode === 'view' && (
        <div className={styles.viewHeatBar} aria-hidden>
          <span>Restringida</span>
          <div className={styles.viewHeatScale} />
          <span>Premium</span>
        </div>
      )}
      {showEgress && (
        <ul id="pos-egress-legend" className={styles.egressLegend} aria-label="Leyenda de salidas">
          <li>
            <span className={`${styles.swatch} ${styles.swatchExit}`} aria-hidden />
            Salida
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchRoute}`} aria-hidden />
            Ruta
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchRouteActive}`} aria-hidden />
            Activa
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchBottleneck}`} aria-hidden />
            Cuello
          </li>
        </ul>
      )}
      {showEgress && egressOverlay && (
        <p id="pos-egress-status" className={styles.egressHint} role="status" aria-live="polite">
          {egressOverlay.hasNetwork
            ? `Rutas · ${egressOverlay.paths.length} sec.${
                egressOverlay.clearanceMinutes != null
                  ? ` · ~${egressOverlay.clearanceMinutes.toFixed(1)} min`
                  : ''
              }`
            : 'Sin red de egreso'}
        </p>
      )}

      {view3d ? (
        <div className={`${styles.mapShell} ${styles.mapShell3d}`}>
          {Viewer3D ? (
            <Viewer3D
              mode="orbit"
              height={viewerHeight}
              currency="MXN"
              seats={seats3d}
              selectedIds={selected}
              onToggleSeat={(id) => {
                const seat = seats.find((x) => x.id === id);
                const st = statusBySeat[id];
                if (!seat || !statusReady || !isSellable(st) || st === 'held') return;
                onToggle(id, seat.offerId);
              }}
              stage={map.venue?.stage}
              aisles={map.venue?.aisles}
              obstacles={map.venue?.obstacles}
              stairs={map.venue?.stairs}
              exits={map.venue?.exits}
              furniture={map.venue?.furniture}
              focusPoints={map.venue?.focusPoints}
              levels={map.venue?.levels}
              mapData={map}
            />
          ) : (
            <p className={styles.empty} role="status">
              Cargando la vista 3D
            </p>
          )}
        </div>
      ) : (
        <div
          ref={viewportRef}
          className={styles.mapShell}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        >
          <p className={styles.stage}>Escenario</p>
          <div className={styles.zoom}>
            <button type="button" onClick={() => zoomBy(1.4)} aria-label="Acercar">
              +
            </button>
            <button type="button" onClick={() => zoomBy(1 / 1.4)} aria-label="Alejar">
              −
            </button>
            <button type="button" onClick={fit} aria-label="Ver todo el plano">
              Todo
            </button>
          </div>
          <svg
            className={styles.map}
            role="img"
            aria-label={showEgress ? 'Mapa POS con rutas de salida' : 'Mapa POS'}
            aria-describedby={showEgress ? 'pos-egress-legend pos-egress-status' : undefined}
          >
            <g transform={`translate(${tx} ${ty}) scale(${scale})`}>
              {projected.stage ? (
                <rect
                  x={projected.stage.x}
                  y={projected.stage.y}
                  width={projected.stage.width}
                  height={18}
                  rx={2}
                  className={styles.stageRect}
                />
              ) : (
                <rect
                  x={bounds.minX + (bounds.width - bounds.width * 0.42) / 2}
                  y={bounds.minY - 32}
                  width={bounds.width * 0.42}
                  height={18}
                  rx={2}
                  className={styles.stageRect}
                />
              )}
              {projected.aisles.map((aisle) => {
                if (levelFilter !== 'ALL' && aisle.levelId && aisle.levelId !== levelFilter) {
                  return null;
                }
                return (
                  <polyline
                    key={aisle.id}
                    points={aisle.points.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="rgba(148,163,184,0.4)"
                    strokeWidth={10}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
              {projected.obstacles.map((obs) => {
                if (levelFilter !== 'ALL' && obs.levelId && obs.levelId !== levelFilter) {
                  return null;
                }
                return (
                  <polygon
                    key={obs.id}
                    points={obs.points.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="rgba(63,63,70,0.5)"
                    stroke="rgba(161,161,170,0.45)"
                    strokeWidth={1}
                  />
                );
              })}
              {projected.stairs.map((stair) => {
                if (
                  levelFilter !== 'ALL' &&
                  stair.fromLevelId &&
                  stair.toLevelId &&
                  stair.fromLevelId !== levelFilter &&
                  stair.toLevelId !== levelFilter
                ) {
                  return null;
                }
                return (
                  <polyline
                    key={stair.id}
                    points={stair.points.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="rgba(251,146,60,0.75)"
                    strokeWidth={12}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="8 5"
                  />
                );
              })}
              {projected.exits.map((ex) => {
                if (levelFilter !== 'ALL' && ex.levelId && ex.levelId !== levelFilter) return null;
                if (!ex.points.length) return null;
                const [x, y] = ex.points[0];
                const r = Math.max((ex.width ?? 32) * 0.28, 7);
                return (
                  <g key={ex.id} style={{ pointerEvents: 'none' }}>
                    {ex.points.length >= 2 ? (
                      <polyline
                        points={ex.points.map(([px, py]) => `${px},${py}`).join(' ')}
                        fill="none"
                        stroke="rgba(34,197,94,0.5)"
                        strokeWidth={ex.width ?? 28}
                        strokeLinecap="round"
                      />
                    ) : null}
                    <circle
                      cx={x}
                      cy={y}
                      r={r}
                      fill="rgba(34,197,94,0.9)"
                      stroke="#14532d"
                      strokeWidth={1.5}
                    />
                    <text
                      x={x}
                      y={y - r - 3}
                      textAnchor="middle"
                      fontSize={8}
                      fontWeight={700}
                      fill="#bbf7d0"
                    >
                      {ex.label ?? 'Salida'}
                    </text>
                  </g>
                );
              })}
              {showEgress &&
                egressOverlay?.paths.map((path) => {
                  const active = path.sectionId === highlightEgressSectionId;
                  return (
                    <polyline
                      key={`egress-${path.sectionId}`}
                      points={path.points.map(([x, y]) => `${x},${y}`).join(' ')}
                      fill="none"
                      stroke={active ? '#f472b6' : 'rgba(244,114,182,0.4)'}
                      strokeWidth={active ? 5 : 2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={active ? '10 6' : '6 5'}
                      opacity={active ? 0.95 : 0.55}
                      style={{ pointerEvents: 'none' }}
                    />
                  );
                })}
              {showEgress &&
                egressOverlay?.bottlenecks.map((b) => (
                  <polyline
                    key={`bn-${b.edgeId}`}
                    points={b.points.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="rgba(251,146,60,0.9)"
                    strokeWidth={6}
                    strokeLinecap="round"
                    opacity={0.85}
                    style={{ pointerEvents: 'none' }}
                  />
                ))}

              {projected.furniture.map((item) => {
                if (levelFilter !== 'ALL' && item.levelId && item.levelId !== levelFilter) {
                  return null;
                }
                if (item.type === 'led') {
                  return (
                    <g
                      key={item.id}
                      transform={`translate(${item.x} ${item.y})`}
                      style={{ pointerEvents: 'none' }}
                    >
                      <rect
                        x={-26}
                        y={-8}
                        width={52}
                        height={16}
                        rx={2}
                        fill="#1a0510"
                        stroke="var(--bl-accent-text)"
                        strokeWidth={1}
                      />
                      <rect
                        x={-22}
                        y={-5}
                        width={44}
                        height={10}
                        rx={1}
                        fill="var(--bl-accent-text)"
                        opacity={0.55}
                      />
                      <text
                        y={-12}
                        textAnchor="middle"
                        fontSize={7}
                        fontWeight={700}
                        fill="#fda4af"
                      >
                        LED
                      </text>
                    </g>
                  );
                }
                if (item.type === 'speaker') {
                  return (
                    <g
                      key={item.id}
                      transform={`translate(${item.x} ${item.y})`}
                      style={{ pointerEvents: 'none' }}
                    >
                      <rect
                        x={-7}
                        y={-10}
                        width={14}
                        height={20}
                        rx={2}
                        fill="#0f0f12"
                        stroke="var(--bl-gray-700)"
                        strokeWidth={1}
                      />
                      <circle cx={0} cy={-4} r={3.4} fill="var(--bl-gray-800)" />
                      <circle cx={0} cy={5} r={2.4} fill="var(--bl-gray-800)" />
                    </g>
                  );
                }
                if (item.type === 'door') {
                  return (
                    <g
                      key={item.id}
                      transform={`translate(${item.x} ${item.y})`}
                      style={{ pointerEvents: 'none' }}
                    >
                      <rect
                        x={-10}
                        y={-4}
                        width={20}
                        height={8}
                        rx={1}
                        fill="rgba(34,197,94,0.35)"
                        stroke="var(--bl-success)"
                        strokeWidth={1.2}
                      />
                      <text y={-8} textAnchor="middle" fontSize={7} fill="#86efac" fontWeight={700}>
                        Puerta
                      </text>
                    </g>
                  );
                }
                return null;
              })}

              {(map.venue?.focusPoints ?? []).map((f) => {
                if (levelFilter !== 'ALL' && f.levelId && f.levelId !== levelFilter) return null;
                return (
                  <g key={f.id} style={{ pointerEvents: 'none' }}>
                    <circle
                      cx={f.x}
                      cy={f.y}
                      r={6}
                      fill="rgba(250,250,250,0.92)"
                      stroke="var(--bl-accent)"
                      strokeWidth={2}
                    />
                    <text
                      x={f.x}
                      y={f.y - 10}
                      textAnchor="middle"
                      fontSize={8}
                      fontWeight={700}
                      fill="#fecdd3"
                    >
                      {f.label ?? 'Foco'}
                    </text>
                  </g>
                );
              })}

              {map.sections.map((sec) => {
                if (!sec.seats.length) return null;
                // Con todo el recinto a la vista los nombres se enciman: salen al acercar o al elegir un nivel.
                if (scale < 0.9 && map.sections.length > 6) return null;
                if (levelFilter !== 'ALL' && (sec.levelId ?? '') !== levelFilter) return null;
                const xs = sec.seats.map((s) => s.x);
                const ys = sec.seats.map((s) => s.y);
                const lx = (Math.min(...xs) + Math.max(...xs)) / 2;
                const ly = Math.min(...ys) - 12 - 4 / scale;
                return (
                  <text
                    key={sec.id}
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    className={styles.sectionLabel}
                    fontSize={Math.max(12 / scale, 5)}
                  >
                    {sec.name}
                  </text>
                );
              })}
              {seats.map((s) => {
                if (levelFilter !== 'ALL' && (s.levelId ?? '') !== levelFilter) return null;
                const st = statusBySeat[s.id];
                const blocked = Boolean(s.visibility?.blocked);
                const price = typeof s.price === 'number' ? s.price : 0;
                const overBudget = priceCap != null && price > priceCap;
                const disabled =
                  !statusReady || !isSellable(st) || st === 'held' || blocked || overBudget;
                const viewScore = sightlineBySeat?.get(s.id);
                const fill = blocked
                  ? '#1B1B1E'
                  : heatMode === 'price' &&
                      price > 0 &&
                      priceRange.max > 0 &&
                      !selected.includes(s.id)
                    ? priceHeatColor(price, priceRange.min, priceRange.max)
                    : heatMode === 'view' && viewScore != null && !selected.includes(s.id)
                      ? sightlineHeatColor(viewScore)
                      : seatFill(s.id, s.sectionColor);
                return (
                  <g
                    key={s.id}
                    transform={`translate(${s.x} ${s.y}) rotate(${s.rotation ?? 0})`}
                    opacity={blocked || overBudget ? 0.4 : 1}
                  >
                    <rect
                      x={-7}
                      y={-6}
                      width={14}
                      height={12}
                      rx={2}
                      fill={fill}
                      stroke={selected.includes(s.id) || st === 'held' ? '#C6A56D' : 'transparent'}
                      strokeWidth={selected.includes(s.id) ? 2.5 : 1}
                      strokeDasharray={
                        st === 'held' && !selected.includes(s.id) ? '2 1.5' : undefined
                      }
                      className={disabled ? styles.seatDisabled : styles.seat}
                      tabIndex={disabled ? -1 : 0}
                      role="button"
                      aria-label={s.label}
                      aria-pressed={selected.includes(s.id)}
                      aria-disabled={disabled}
                      onFocus={() => setFocusedId(s.id)}
                      onClick={() => !disabled && !justDragged.current && onToggle(s.id, s.offerId)}
                      onKeyDown={(e) => onKeyDown(e, s.id, disabled, s.offerId)}
                    />
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      )}

      {/* La leyenda va debajo: arriba solo quedan los botones y el plano gana alto. */}
      <div className={styles.mapFoot}>
        <ul className={styles.legend}>
          <li>
            <span className={`${styles.dot} ${styles.dotAvailable}`} /> Libre{' '}
            <em>{counts.available}</em>
          </li>
          <li>
            <span className={`${styles.dot} ${styles.dotHeld}`} /> Apartado <em>{counts.held}</em>
          </li>
          <li>
            <span className={`${styles.dot} ${styles.dotSold}`} /> Vendido <em>{counts.sold}</em>
          </li>
          <li>
            <span className={`${styles.dot} ${styles.dotSelected}`} /> Seleccionado{' '}
            <em>{selected.length}</em>
          </li>
        </ul>
        <span className={live ? styles.liveOn : styles.liveOff}>
          {live ? 'En vivo' : 'Actualiza cada 30 s'}
        </span>
      </div>

      <p className={styles.focusHint}>
        {focused
          ? `${focused.label}${focused.sectionName ? ` · ${focused.sectionName}` : ''}${focused.price != null ? ` · $${focused.price}` : ''}`
          : 'Toca los asientos para elegirlos'}
      </p>
    </div>
  );
}
