'use client';

import { friendlyError } from '@/lib/errors';
import {
  memo,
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
import { formatNumber, formatTicketAmount } from '@boletera/ui';
import { ESCALONES, escalonesPorOferta, resumirSeleccion } from './v5/venta-helpers';
import { Glifo } from './v5/Glifos';
import styles from './PosSeatMap.module.scss';

type HeatMode = 'off' | 'price' | 'view';

const MIN_SCALE = 0.1;
const MAX_SCALE = 9;
/** Pantalla táctil (dedo, no mouse): la zona abre lo bastante cerca para tocar cada butaca. */
function esTactil(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

/** Radio de la butaca: 0.48 del paso entre butacas (22 unidades en los recintos sembrados), como la maqueta. */
const R = 10.5;
/** Las de otras zonas, con una zona abierta: chicas y tenues. */
const R_OTRA = R * 0.55;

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
    seats?: {
      id: string;
      label?: string;
      row?: string;
      x: number;
      y: number;
      rotation?: number;
    }[];
  }[];
  viewport?: { minX?: number; minY?: number; width?: number; height?: number };
};

type OfferRef = { id: string; zone: string; name?: string; basePrice: string | number };

type SeatView = {
  id: string;
  index: number;
  x: number;
  y: number;
  rotation: number;
  label: string;
  row?: string;
  levelId?: string;
  blocked: boolean;
  sectionId: string;
  sectionName: string;
  price?: number;
  offerId?: string;
  tier: number;
  transform: string;
};

/** Clase de la butaca según su estado; precalculadas para no armar cadenas 5 000 veces por render. */
const CLS = {
  free: Array.from({ length: ESCALONES }, (_, i) => `${styles.seat} ${styles[`t${i}`]}`),
  dim: Array.from(
    { length: ESCALONES },
    (_, i) => `${styles.seat} ${styles[`t${i}`]} ${styles.dim}`
  ),
  off: `${styles.seat} ${styles.off}`,
  held: `${styles.seat} ${styles.held}`,
  sel: `${styles.seat} ${styles.sel}`,
  heat: `${styles.seat} ${styles.heat}`,
  blocked: `${styles.seat} ${styles.blocked}`,
} as const;

/**
 * Capa de butacas. Es lo único caro del plano (hasta 6 000 rectángulos) y NO depende del zoom ni del arrastre:
 * va en `memo`, así mover o acercar el plano no vuelve a pintar ninguna butaca (solo cambia el `transform` del grupo).
 */
const SeatsLayer = memo(function SeatsLayer({
  seats,
  statusBySeat,
  selectedSet,
  statusReady,
  focusSet,
  heatMode,
  priceRange,
  priceCap,
  sightlineBySeat,
  levelFilter,
}: {
  seats: SeatView[];
  statusBySeat: Record<string, string>;
  selectedSet: Set<string>;
  statusReady: boolean;
  focusSet: Set<string> | null;
  heatMode: HeatMode;
  priceRange: { min: number; max: number };
  priceCap: number | null;
  sightlineBySeat: Map<string, number> | null;
  levelFilter: string;
}) {
  return (
    <g>
      {seats.map((s) => {
        if (levelFilter !== 'ALL' && (s.levelId ?? '') !== levelFilter) return null;
        const st = statusBySeat[s.id];
        const picked = selectedSet.has(s.id);
        const price = typeof s.price === 'number' ? s.price : 0;
        const overBudget = priceCap != null && price > priceCap;
        const sellable = isSellable(st);
        const disabled = !statusReady || !sellable || st === 'held' || s.blocked || overBudget;
        let cls: string;
        let fill: string | undefined;
        if (picked) cls = CLS.sel;
        else if (s.blocked) cls = CLS.blocked;
        else if (st === 'held') cls = CLS.held;
        else if (!sellable)
          cls =
            focusSet != null && !(s.offerId && focusSet.has(s.offerId))
              ? `${CLS.off} ${styles.dim}`
              : CLS.off;
        else if (heatMode === 'price' && price > 0 && priceRange.max > 0) {
          cls = CLS.heat;
          fill = priceHeatColor(price, priceRange.min, priceRange.max);
        } else if (heatMode === 'view' && sightlineBySeat?.get(s.id) != null) {
          cls = CLS.heat;
          fill = sightlineHeatColor(sightlineBySeat.get(s.id)!);
        } else {
          const dimmed = focusSet != null && !(s.offerId && focusSet.has(s.offerId));
          cls = dimmed ? CLS.dim[s.tier]! : CLS.free[s.tier]!;
        }
        const otra = focusSet != null && !picked && !(s.offerId && focusSet.has(s.offerId));
        const r = otra ? R_OTRA : R;
        // Elegida (maqueta): blanca, con un anillo oscuro y un aro dorado por fuera; no se confunde con las libres.
        const aro = picked ? (
          <rect
            key={`${s.id}-aro`}
            className={styles.aro}
            transform={s.transform}
            x={-r - 2.6}
            y={-r - 2.6}
            width={(r + 2.6) * 2}
            height={(r + 2.6) * 2}
            rx={r + 2.6}
            pointerEvents="none"
            aria-hidden="true"
          />
        ) : null;
        return [
          aro,
          <rect
            key={s.id}
            data-i={s.index}
            className={overBudget ? `${cls} ${styles.dim}` : cls}
            style={fill ? { fill } : undefined}
            transform={s.transform}
            x={-r}
            y={-r}
            width={r * 2}
            height={r * 2}
            rx={r}
            tabIndex={disabled ? -1 : 0}
            role="button"
            aria-label={s.label}
            aria-pressed={picked}
            aria-disabled={disabled}
          />,
        ];
      })}
    </g>
  );
});

/** Globo champaña sobre lo elegido («F · 11–12»). Se contra-escala para leerse igual con cualquier zoom. */
function Globo({
  x,
  y,
  texto,
  scale,
  abajo = false,
}: {
  x: number;
  y: number;
  texto: string;
  scale: number;
  abajo?: boolean;
}) {
  // Maqueta: píldora champaña de 32 px de alto con letra de 16 y su pico hacia lo elegido. `abajo`: cuando arriba
  // taparía la caja de «Escenario» (teléfono), la píldora va debajo con el pico hacia arriba.
  const w = Math.max(60, texto.length * 7.4 + 20);
  return (
    <g
      className={styles.call}
      transform={`translate(${x} ${y}) scale(${1 / Math.max(scale, 0.05)})${abajo ? ' scale(1 -1)' : ''}`}
      pointerEvents="none"
    >
      <path
        d={`M${-w / 2 + 14},-40 h${w - 28} a14,14 0 0 1 0,28 h${-(w / 2 - 20)} l-6,6 l-6,-6 h${-(w / 2 - 20)} a14,14 0 0 1 0,-28 z`}
        className={styles.callBg}
      />
      <text
        x={0}
        y={abajo ? 26 : -26}
        textAnchor="middle"
        className={styles.callTx}
        transform={abajo ? 'scale(1 -1)' : undefined}
      >
        {texto}
      </text>
    </g>
  );
}

export function PosSeatMap({
  eventId,
  mapData,
  selected,
  onToggle,
  offers = [],
  focusOfferIds = null,
  focusKey = '',
  globo = true,
}: {
  eventId: string;
  mapData: PosMapData | null;
  selected: string[];
  /** `offerId` es la oferta de la sección del asiento (si se pudo resolver). */
  onToggle: (seatId: string, offerId?: string) => void;
  offers?: OfferRef[];
  /**
   * Secciones de la zona elegida en los chips de la sala: el plano se acerca a ellas y atenúa el resto. `null` = todo.
   * `focusKey` cambia cada vez que se elige (o se suelta) una zona, para volver a encuadrar aunque sea la misma.
   */
  focusOfferIds?: string[] | null;
  focusKey?: string;
  /** Globo «Fila A · 3 y 4» sobre lo elegido. En la venta por butaca la maqueta no lo lleva: lo dice el panel. */
  globo?: boolean;
}) {
  const [statusBySeat, setStatusBySeat] = useState<Record<string, string>>({});
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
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
  const [animar, setAnimar] = useState(false);
  const [big, setBig] = useState(false);
  // Niveles, capas, 3D y ampliar van juntos detrás de «Vistas» (la maqueta solo trae la zona y el zoom).
  const [opciones, setOpciones] = useState(false);
  const [view3d, setView3d] = useState(false);
  const [Viewer3D, setViewer3D] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [viewer3dError, setViewer3dError] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(
    null
  );
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const justDragged = useRef(false);
  const lastFocusKey = useRef<string | null>(null);

  const map = useMemo(() => normalizeSeatMap(mapData ?? { sections: [] }), [mapData]);
  const scene = useMemo(() => resolveGeometry(map), [map]);
  const projected = useMemo(() => projectTo2D(scene), [scene]);
  const bounds = useMemo(() => projected.bounds, [projected.bounds]);
  const tiers = useMemo(() => escalonesPorOferta(offers), [offers]);
  // Primera fila del recinto: el escenario se dibuja pegado a ella (maqueta), no donde lo dejó el plano de origen.
  const primeraFilaY = useMemo(() => {
    let m = Infinity;
    for (const sec of mapData?.sections ?? [])
      for (const st of sec.seats ?? []) if (st.y < m) m = st.y;
    return m;
  }, [mapData]);

  const seats = useMemo<SeatView[]>(() => {
    const bySection = new Map(map.sections.map((sec) => [sec.id, sec]));
    const offerBySection = new Map<string, OfferRef | null>();
    return projected.seats.map((s, index) => {
      const section = bySection.get(s.sectionId);
      let offer = offerBySection.get(s.sectionId);
      if (offer === undefined) {
        offer =
          offers.find(
            (o) =>
              o.zone.toLowerCase() === (section?.slug ?? '').toLowerCase() ||
              o.zone.toLowerCase() === (section?.name ?? '').toLowerCase()
          ) ?? null;
        offerBySection.set(s.sectionId, offer);
      }
      return {
        id: s.id,
        index,
        x: s.x,
        y: s.y,
        rotation: s.rotation ?? 0,
        label: s.label,
        row: s.row,
        levelId: s.levelId,
        blocked: Boolean(s.visibility?.blocked),
        sectionId: s.sectionId,
        sectionName: section?.name ?? s.sectionId,
        price: offer ? Number(offer.basePrice) : undefined,
        offerId: offer?.id,
        tier: offer ? (tiers.get(offer.id) ?? 3) : 4,
        transform: `translate(${s.x} ${s.y}) rotate(${s.rotation ?? 0})`,
      };
    });
  }, [projected.seats, map.sections, offers, tiers]);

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
    let min = Infinity;
    let max = 0;
    for (const s of visibleSeats) {
      if (typeof s.price === 'number' && Number.isFinite(s.price) && s.price > 0) {
        if (s.price < min) min = s.price;
        if (s.price > max) max = s.price;
      }
    }
    return max > 0 ? { min, max } : { min: 0, max: 0 };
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

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const selectedRef = useRef(selectedSet);
  selectedRef.current = selectedSet;
  const seatById = useMemo(() => new Map(seats.map((s) => [s.id, s])), [seats]);

  const highlightEgressSectionId = useMemo(() => {
    if (!egressOverlay?.paths.length) return null;
    if (selected.length) {
      const seat = seatById.get(selected[0]!);
      if (seat?.sectionId) return seat.sectionId;
    }
    return egressOverlay.paths[0]?.sectionId ?? null;
  }, [egressOverlay, selected, seatById]);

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

  const focusSet = useMemo(
    () => (focusOfferIds && focusOfferIds.length ? new Set(focusOfferIds) : null),
    [focusOfferIds]
  );

  /** Encuadra butacas (las de la zona elegida, o todo el recinto con su escenario) al recuadro. */
  const fit = useCallback(
    (only?: Set<string> | null, animate = false) => {
      const el = viewportRef.current;
      if (!el || !visibleSeats.length) return;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const use = only
        ? visibleSeats.filter((s) => s.offerId && only.has(s.offerId))
        : visibleSeats;
      const list = use.length ? use : visibleSeats;
      for (const s of list) {
        if (s.x < minX) minX = s.x;
        if (s.x > maxX) maxX = s.x;
        if (s.y < minY) minY = s.y;
        if (s.y > maxY) maxY = s.y;
      }
      if (!only && projected.stage) {
        const st = projected.stage;
        minX = Math.min(minX, st.x);
        maxX = Math.max(maxX, st.x + (st.width ?? 0));
      }
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      if (vw <= 0 || vh <= 0) return;
      if (only && use.length) {
        // Zona abierta: la zona llena el lienzo (butacas de unos 19 px a 1366 × 768). Aire en pantalla, no en
        // unidades del plano: 44 px a los lados para las letras de fila, 72 arriba para la miga y el zoom, 52 abajo
        // para la leyenda.
        minX -= R;
        maxX += R;
        minY -= R;
        maxY += R;
        const izq = vw < 600 ? 28 : 44;
        const arriba = vw < 600 ? 64 : 72;
        const abajo = 52;
        const next = Math.min(
          (vw - izq * 2) / Math.max(maxX - minX, 40),
          (vh - arriba - abajo) / Math.max(maxY - minY, 40),
          5
        );
        // Teléfono: la zona abre lo bastante cerca para tocar una butaca con el dedo (paso de 34 px o más entre
        // butacas vecinas, sin encimarse). Si la zona no cabe, se recorre arrastrando o con dos dedos; «‹» vuelve
        // al recinto. El paso se mide en la propia zona (mediana entre vecinas de la misma fila).
        // Lo mismo en tableta táctil (a 1180 × 820 la zona entera dejaba butacas de 17 px).
        if (vw < 600 || esTactil()) {
          // Vecina más cercana de cada butaca (muestra de hasta 160): la mediana es el paso real de la zona.
          const muestra = use.filter((_, i) => i % Math.max(1, Math.floor(use.length / 160)) === 0);
          const pasos: number[] = [];
          for (const a of muestra) {
            let best = Infinity;
            for (const b of use) {
              if (b === a) continue;
              const d = Math.hypot(b.x - a.x, b.y - a.y);
              if (d > 0 && d < best) best = d;
            }
            if (Number.isFinite(best)) pasos.push(best);
          }
          pasos.sort((a, b) => a - b);
          const paso = pasos.length ? pasos[Math.floor(pasos.length / 2)]! : R * 2.4;
          const tocable = Math.min(MAX_SCALE, 34 / paso);
          // Tableta: la zona entera de alto (todas las filas, de la A a la última, con su letra), tan cerca como
          // quepa sin pasar del paso tocable. Solo el teléfono abre en la fila A y se recorre arrastrando.
          if (vw >= 600) {
            const deAlto = (vh - arriba - abajo) / Math.max(maxY - minY, 40);
            const t = Math.max(next, Math.min(tocable, deAlto));
            if (t > next) {
              const elegidasT = use.filter((st) => selectedRef.current.has(st.id));
              const cxT = elegidasT.length
                ? elegidasT.reduce((n, st) => n + st.x, 0) / elegidasT.length
                : (minX + maxX) / 2;
              const anchoT = (maxX - minX) * t;
              // Si la zona cabe de ancho se centra; si no, la vista va a la selección sin dejar hueco a los lados.
              const txT =
                anchoT <= vw - izq * 2
                  ? (vw - anchoT) / 2 - minX * t
                  : Math.min(izq - minX * t, Math.max(vw - izq - maxX * t, vw / 2 - cxT * t));
              setAnimar(animate);
              setScale(t);
              setTx(txT);
              setTy(arriba + Math.max(0, vh - arriba - abajo - (maxY - minY) * t) / 2 - minY * t);
              return;
            }
          }
          if (tocable > next) {
            // Con butacas elegidas, la vista se centra en ellas; si no, en la butaca de en medio de la primera fila
            // (la fila de menor «y» promedio). En un plano curvo, la butaca más alta de la zona es la punta de una
            // fila, no su centro: encuadrar por el mínimo de «y» dejaba la vista en una esquina de la zona.
            const primeraFila = (() => {
              const porFila = new Map<string, typeof use>();
              for (const st of use) {
                const k = st.row ?? '';
                const l = porFila.get(k);
                if (l) l.push(st);
                else porFila.set(k, [st]);
              }
              let mejor: typeof use = use;
              let mejorY = Infinity;
              for (const [k, l] of porFila) {
                if (!k && porFila.size > 1) continue;
                const y = l.reduce((n, st) => n + st.y, 0) / l.length;
                if (y < mejorY) {
                  mejorY = y;
                  mejor = l;
                }
              }
              const orden = [...mejor].sort((p, q) => p.x - q.x);
              const media = orden[Math.floor(orden.length / 2)]!;
              return { x: media.x, y: media.y };
            })();
            const elegidas = use.filter((st) => selectedRef.current.has(st.id));
            const cx = elegidas.length
              ? elegidas.reduce((n, st) => n + st.x, 0) / elegidas.length
              : primeraFila.x;
            setAnimar(animate);
            setScale(tocable);
            setTx(vw / 2 - cx * tocable);
            if (elegidas.length) {
              const cy = elegidas.reduce((n, st) => n + st.y, 0) / elegidas.length;
              setTy(arriba + (vh - arriba - abajo) / 2 - cy * tocable);
            } else {
              // La fila A queda arriba, con aire para su letra y la miga de pan.
              setTy(arriba + R * tocable * 1.6 - primeraFila.y * tocable);
            }
            return;
          }
        }
        const sobra = Math.max(0, vh - arriba - abajo - (maxY - minY) * next);
        setAnimar(animate);
        setScale(next);
        setTx((vw - (maxX - minX) * next) / 2 - minX * next);
        setTy(arriba + sobra / 2 - minY * next);
        return;
      }
      // Recinto entero (maqueta): aire en pantalla para las zonas y el zoom arriba y la leyenda abajo, que nunca
      // queda encima de una butaca.
      minX -= R;
      maxX += R;
      minY -= R;
      maxY += R;
      // Pantalla baja (laptop de 588 de alto): menos aire arriba y abajo para que el plano llegue al ancho de la
      // maqueta (~666 px) en vez de encogerse a ~520.
      const corto = vw >= 600 && vh < 480;
      const lado = vw < 600 ? 8 : corto ? 16 : 36;
      // Arriba cabe la caja de «Escenario» (28 px) con su aire.
      const arriba = vw < 600 ? 44 : corto ? 40 : 50;
      const abajo = vw < 600 ? 52 : corto ? 52 : 84;
      const next = Math.min(
        (vw - lado * 2) / Math.max(maxX - minX, 40),
        (vh - arriba - abajo) / Math.max(maxY - minY, 40),
        4
      );
      const sobra = Math.max(0, vh - arriba - abajo - (maxY - minY) * next);
      setAnimar(animate);
      setScale(next);
      setTx(vw / 2 - ((minX + maxX) / 2) * next);
      setTy(arriba + sobra / 2 - minY * next);
    },
    [visibleSeats, projected.stage]
  );

  // Encuadre inicial y al cambiar de tamaño; con una zona elegida se queda en ella.
  const focusRef = useRef(focusSet);
  focusRef.current = focusSet;
  useEffect(() => {
    if (view3d) return undefined;
    fit(focusRef.current, false);
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => fit(focusRef.current, false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, big, view3d]);

  // Teléfono con la zona cerca: si una butaca de la venta queda fuera de la vista (la eligió «Mejor disponible» o
  // llegó de otra pantalla), el plano se corre hasta ella sin cambiar el acercamiento. Lo que el cajero toca ya
  // está a la vista, así que tocar no mueve el plano.
  const ultimaElegida = selected.length ? selected[selected.length - 1]! : null;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || view3d || !ultimaElegida || !focusRef.current) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || (vw >= 600 && !esTactil())) return;
    const elegidas = selected
      .map((id) => seatById.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (!elegidas.length) return;
    const arriba = vw < 600 ? 64 : 72;
    const abajo = 52;
    const fuera = elegidas.some((st) => {
      const x = st.x * scale + tx;
      const y = st.y * scale + ty;
      return x < 24 || x > vw - 24 || y < arriba || y > vh - abajo;
    });
    if (!fuera) return;
    const cx = elegidas.reduce((n, st) => n + st.x, 0) / elegidas.length;
    const cy = elegidas.reduce((n, st) => n + st.y, 0) / elegidas.length;
    setAnimar(true);
    setTx(vw / 2 - cx * scale);
    setTy(arriba + (vh - arriba - abajo) / 2 - cy * scale);
    // Solo cuando cambia la venta: mover el plano a mano no debe regresarlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ultimaElegida, selected.length, view3d]);

  // Al elegir (o soltar) una zona en los chips, el plano se acerca con calma a esa zona.
  useEffect(() => {
    if (lastFocusKey.current === null) {
      lastFocusKey.current = focusKey;
      return;
    }
    if (lastFocusKey.current === focusKey) return;
    lastFocusKey.current = focusKey;
    if (!view3d) fit(focusSet, true);
  }, [focusKey, focusSet, fit, view3d]);

  function zoomBy(factor: number, cx?: number, cy?: number) {
    const el = viewportRef.current;
    if (!el) return;
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    setAnimar(false);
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
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      drag.current = null;
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, tx, ty, moved: false };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (pointers.current.has(e.pointerId)) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    // Dos dedos: acercar y alejar (teléfono y tableta).
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const el = viewportRef.current;
      if (el && dist > 0) {
        const r = el.getBoundingClientRect();
        zoomBy(dist / pinch.current, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top);
        pinch.current = dist;
        justDragged.current = true;
      }
      return;
    }
    const d = drag.current;
    if (!d) {
      // Sin arrastre: la etiqueta de la butaca bajo el cursor.
      const target = (e.target as Element | null)?.closest?.('[data-i]');
      const seat = target ? seats[Number(target.getAttribute('data-i'))] : undefined;
      const el = viewportRef.current;
      if (seat && el) {
        const r = el.getBoundingClientRect();
        setTip({
          text: seatTip(seat, statusBySeat[seat.id]),
          x: e.clientX - r.left,
          y: e.clientY - r.top,
        });
      } else setTip((t) => (t ? null : t));
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    d.moved = true;
    setAnimar(false);
    setTip(null);
    setTx(d.tx + dx);
    setTy(d.ty + dy);
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    // Si hubo arrastre, el clic que sigue no debe elegir el asiento que quedó debajo.
    justDragged.current = justDragged.current || Boolean(drag.current?.moved);
    drag.current = null;
    if (justDragged.current) setTimeout(() => (justDragged.current = false), 0);
  }

  function seatTip(seat: SeatView, st: string | undefined): string {
    const estado = st === 'held' ? 'Apartado' : isSellable(st) ? 'Libre' : 'Ocupado';
    const precio =
      seat.price != null && isSellable(st) ? ` · ${formatTicketAmount(seat.price)}` : '';
    return `${seat.sectionName} · ${seat.label} · ${estado}${precio}`;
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
  const viewerHeight = big ? Math.max(420, winH - 150) : Math.max(320, Math.min(900, winH - 430));

  const seats3d = useMemo(() => {
    if (!view3d) return [];
    const flat = map.sections.flatMap((sec) => sec.seats.map((seat) => ({ seat, sec })));
    return flat.map(({ seat, sec }) => {
      const mine = seatById.get(seat.id);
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
        color: sec.color ?? '#73ABE3',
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
  }, [view3d, map.sections, seatById, statusBySeat]);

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

  function toggleSeat(i: number) {
    const s = seats[i];
    if (!s) return;
    const st = statusBySeat[s.id];
    const price = typeof s.price === 'number' ? s.price : 0;
    const overBudget = priceCap != null && price > priceCap;
    if (!statusReady || !isSellable(st) || st === 'held' || s.blocked || overBudget) return;
    onToggle(s.id, s.offerId);
  }

  function onSeatClick(e: React.MouseEvent<SVGGElement>) {
    if (justDragged.current) return;
    const el = (e.target as Element).closest('[data-i]');
    if (el) toggleSeat(Number(el.getAttribute('data-i')));
  }

  function onSeatKeyDown(e: KeyboardEvent<SVGGElement>) {
    const el = (e.target as Element).closest('[data-i]');
    if (!el) return;
    const i = Number(el.getAttribute('data-i'));
    const s = seats[i];
    if (!s) return;
    // Enter sobre un asiento YA elegido no lo suelta: sigue hasta el atajo
    // global «Enter → Cobrar». Antes, clic en el asiento (queda con el foco) y
    // Enter para cobrar lo deseleccionaba y dejaba el cobro en $0.00.
    // Espacio alterna siempre; Enter sólo elige.
    if (e.key === 'Enter' && selectedSet.has(s.id)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Que el atajo global no procese la misma tecla además del asiento.
      e.stopPropagation();
      toggleSeat(i);
    }
  }

  function onSeatFocus(e: React.FocusEvent<SVGGElement>) {
    // Solo con teclado: el foco que deja un clic no debe dejar la etiqueta pegada abajo.
    if (!(e.target as Element).matches?.(':focus-visible')) return;
    const el = (e.target as Element).closest?.('[data-i]');
    const seat = el ? seats[Number(el.getAttribute('data-i'))] : undefined;
    if (seat) setTip({ text: seatTip(seat, statusBySeat[seat.id]), x: -1, y: -1 });
  }

  // Letras de fila: la primera butaca de cada fila de cada sección, apenas hacia afuera.
  // Letra de fila a los dos lados de cada fila (maqueta): se pone afuera de la primera y la última butaca, en la
  // dirección de la fila. `d` es cuánto se separa, en unidades, y se calcula al pintar según el zoom.
  const rowLabels = useMemo(() => {
    const filas = new Map<string, { seat: SeatView; n: number }[]>();
    for (const s of seats) {
      if (!s.row) continue;
      const m = /(\d+)\D*$/.exec(s.label);
      const n = m ? parseInt(m[1]!, 10) : 0;
      const key = `${s.sectionId}|${s.row}`;
      const lista = filas.get(key);
      if (lista) lista.push({ seat: s, n });
      else filas.set(key, [{ seat: s, n }]);
    }
    const out: {
      key: string;
      fila: string;
      row: string;
      levelId?: string;
      offerId?: string;
      x: number;
      y: number;
      ux: number;
      uy: number;
    }[] = [];
    for (const [key, lista] of filas) {
      lista.sort((a, b) => a.n - b.n);
      const extremos: [SeatView, SeatView | undefined, string][] = [
        [lista[0]!.seat, lista[1]?.seat, 'a'],
        [lista[lista.length - 1]!.seat, lista[lista.length - 2]?.seat, 'b'],
      ];
      for (const [e, vecino, lado] of extremos) {
        let ux = 0;
        let uy = 0;
        if (vecino && vecino !== e) {
          const d = Math.hypot(e.x - vecino.x, e.y - vecino.y) || 1;
          ux = (e.x - vecino.x) / d;
          uy = (e.y - vecino.y) / d;
        } else {
          const r = (e.rotation * Math.PI) / 180;
          ux = lado === 'a' ? -Math.cos(r) : Math.cos(r);
          uy = lado === 'a' ? -Math.sin(r) : Math.sin(r);
        }
        out.push({
          key: `${key}|${lado}`,
          fila: key,
          row: e.row!,
          levelId: e.levelId,
          offerId: e.offerId,
          x: e.x,
          y: e.y,
          ux,
          uy,
        });
        if (lista.length === 1) break;
      }
    }
    return out;
  }, [seats]);
  // «sección|fila» de lo elegido: solo esas letras se destacan (una «B» suelta de otra sección sería ruido).
  const selectedRows = useMemo(() => {
    const out = new Set<string>();
    for (const id of selected) {
      const s = seatById.get(id);
      if (s?.row) out.add(`${s.sectionId}|${s.row}`);
    }
    return out;
  }, [selected, seatById]);

  // Halo champaña: un contorno por fila de lo elegido (como la maqueta) y un globo con «F · 11–12».
  const halos = useMemo(() => {
    const groups = new Map<string, SeatView[]>();
    for (const id of selected) {
      const s = seatById.get(id);
      if (!s) continue;
      const key = `${s.sectionId}|${s.row ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    const rects = [...groups.entries()].map(([key, list]) => {
      const a = list.reduce((m, s) => (s.x < m.x ? s : m), list[0]!);
      const b = list.reduce((m, s) => (s.x > m.x ? s : m), list[0]!);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const ang = d > 0 ? (Math.atan2(dy, dx) * 180) / Math.PI : a.rotation;
      return { key, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d, ang };
    });
    const picked = selected.map((id) => seatById.get(id)).filter(Boolean) as SeatView[];
    const resumen = resumirSeleccion(picked.map((s) => ({ id: s.id, label: s.label, row: s.row })));
    const mx = picked.reduce((m, s) => m + s.x, 0) / (picked.length || 1);
    const my = picked.reduce((m, s) => m + s.y, 0) / (picked.length || 1);
    // Una sola fila: «Fila A · 13 y 14», como la maqueta.
    const filas = new Set(picked.map((s) => s.row ?? ''));
    const nums = picked
      .map((s) => (s.label ?? '').split('-').pop() ?? '')
      .filter(Boolean)
      .sort((a, b) => Number(a) - Number(b));
    const unaFila =
      filas.size === 1 && [...filas][0] && nums.length === picked.length && nums.length <= 4;
    const texto = unaFila
      ? `Fila ${[...filas][0]} · ${nums.length === 1 ? nums[0] : `${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}`}`
      : resumen.globo;
    return { rects, globo: texto, mx, my, n: picked.length };
  }, [selected, seatById]);

  if (!seats.length) {
    return <p className={styles.empty}>Sin plano: esta función se vende por sección.</p>;
  }

  const stage = projected.stage;

  return (
    <div className={big ? `${styles.wrap} ${styles.wrapBig}` : styles.wrap}>
      <div
        className={styles.bar}
        hidden={
          !(opciones || view3d || big || heatMode !== 'off' || levelFilter !== 'ALL' || showEgress)
        }
      >
        {!view3d && levels.length > 0 ? (
          <div className={styles.group} role="toolbar" aria-label="Niveles">
            <button
              type="button"
              aria-pressed={levelFilter === 'ALL'}
              onClick={() => setLevelFilter('ALL')}
            >
              Todos
            </button>
            {levels.map((lv) => (
              <button
                key={lv.id}
                type="button"
                aria-pressed={levelFilter === lv.id}
                onClick={() => setLevelFilter(lv.id)}
              >
                {lv.name}
              </button>
            ))}
          </div>
        ) : null}
        <span className={styles.grow} />
        {!view3d ? (
          <div className={styles.group} role="toolbar" aria-label="Capas del plano">
            {priceRange.max > 0 ? (
              <button
                type="button"
                aria-pressed={heatMode === 'price'}
                onClick={() => toggleHeat('price')}
                title="Colorea asientos por precio de oferta"
              >
                Precio
              </button>
            ) : null}
            <button
              type="button"
              aria-pressed={heatMode === 'view'}
              onClick={() => toggleHeat('view')}
              title="Colorea asientos por calidad de vista"
            >
              Vista
            </button>
            {projected.aisles.length || projected.exits.length || projected.stairs.length ? (
              <button
                type="button"
                aria-pressed={showEgress}
                aria-controls="pos-egress-legend pos-egress-status"
                onClick={() => setShowEgress((v) => !v)}
                title="Rutas de salida por sección"
              >
                Salidas
              </button>
            ) : null}
          </div>
        ) : null}
        <div className={styles.group}>
          <button
            type="button"
            aria-pressed={view3d}
            disabled={viewer3dError}
            onClick={() => setView3d((v) => !v)}
            title={view3d ? 'Volver al plano' : 'Ver el recinto en 3D'}
          >
            {view3d ? 'Plano' : '3D'}
          </button>
          <button type="button" aria-pressed={big} onClick={() => setBig((v) => !v)}>
            {big ? 'Cerrar' : 'Ampliar'}
          </button>
        </div>
      </div>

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

      {heatMode === 'price' && priceRange.max > 0 && (
        <div className={styles.heatPanel}>
          <div className={styles.heatBar} aria-hidden>
            <span>${formatNumber(priceRange.min, 0)}</span>
            <div className={styles.priceScale} />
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
        <div className={styles.heatBar} aria-hidden>
          <span>Restringida</span>
          <div className={styles.viewScale} />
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
                const seat = seatById.get(id);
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
          onPointerCancel={onPointerUp}
          onPointerLeave={(e) => {
            onPointerUp(e);
            setTip((t) => (t && t.x >= 0 ? null : t));
          }}
        >
          <div className={styles.zoom}>
            <button type="button" onClick={() => zoomBy(1.4)} aria-label="Acercar">
              <Glifo nombre="mas" size={18} />
            </button>
            <button type="button" onClick={() => zoomBy(1 / 1.4)} aria-label="Alejar">
              <Glifo nombre="menos" size={18} />
            </button>
          </div>
          {focusSet ? null : (
            <div className={styles.vistasCaja}>
              <button type="button" onClick={() => fit(null, true)} aria-label="Ver todo el plano">
                Todo
              </button>
              <button
                type="button"
                className={styles.vistas}
                aria-expanded={opciones}
                onClick={() => setOpciones((v) => !v)}
              >
                Vistas
              </button>
            </div>
          )}
          <svg
            className={styles.map}
            data-lejos={scale * R < 6 ? '' : undefined}
            role="group"
            aria-label={showEgress ? 'Plano con rutas de salida' : 'Plano de butacas'}
            aria-describedby={showEgress ? 'pos-egress-legend pos-egress-status' : undefined}
          >
            <defs>
              {Array.from({ length: ESCALONES }, (_, i) => (
                <linearGradient key={i} id={`pos-seat-t${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" className={styles[`gtop${i}`]} />
                  <stop offset="1" className={styles[`gbot${i}`]} />
                </linearGradient>
              ))}
              <linearGradient id="pos-seat-sel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ffffff" />
                <stop offset="1" stopColor="#f1ede4" />
              </linearGradient>
              <linearGradient id="pos-stage" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" className={styles.stageTop} />
                <stop offset="1" className={styles.stageBot} />
              </linearGradient>
            </defs>
            <g
              className={animar ? `${styles.cam} ${styles.camAnim}` : styles.cam}
              style={{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }}
            >
              {/* Zona abierta: sin «Escenario» (quedaba rebanado bajo la píldora; la maqueta no lo dibuja ahí). */}
              {focusSet ? null : stage ? (
                <g pointerEvents="none">
                  {(() => {
                    // Maqueta: un rectángulo redondeado oscuro con «Escenario» en letra de 16, pegado a la primera fila.
                    const base = Number.isFinite(primeraFilaY)
                      ? Math.max(stage.y + (stage.depth ?? 60), primeraFilaY - R - 12 / scale)
                      : stage.y + (stage.depth ?? 60);
                    const alto = 28 / scale;
                    const ancho = Math.max(Math.min(stage.width, 200 / scale), 112 / scale);
                    const cx = stage.x + stage.width / 2;
                    return (
                      <>
                        <rect
                          x={cx - ancho / 2}
                          y={base - alto}
                          width={ancho}
                          height={alto}
                          rx={8 / scale}
                          className={styles.stageCaja}
                          strokeWidth={1 / scale}
                        />
                        <text
                          x={cx}
                          y={base - alto / 2}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className={styles.stageTx}
                          fontSize={16 / scale}
                        >
                          Escenario
                        </text>
                      </>
                    );
                  })()}
                </g>
              ) : (
                <g pointerEvents="none">
                  <rect
                    x={bounds.minX + (bounds.width - bounds.width * 0.42) / 2}
                    y={bounds.minY - 40}
                    width={bounds.width * 0.42}
                    height={26}
                    rx={6}
                    fill="url(#pos-stage)"
                  />
                  <text
                    x={bounds.minX + bounds.width / 2}
                    y={bounds.minY - 22}
                    textAnchor="middle"
                    className={styles.stageTx}
                    fontSize={Math.min(34, 11 / scale)}
                    letterSpacing={Math.min(34, 11 / scale) * 0.4}
                  >
                    ESCENARIO
                  </text>
                </g>
              )}
              {projected.aisles.map((aisle) => {
                if (levelFilter !== 'ALL' && aisle.levelId && aisle.levelId !== levelFilter) {
                  return null;
                }
                return (
                  <polyline
                    key={aisle.id}
                    points={aisle.points.map(([x, y]) => `${x},${y}`).join(' ')}
                    className={styles.aisle}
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
                    className={styles.obstacle}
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
                    className={styles.stair}
                  />
                );
              })}
              {projected.exits.map((ex) => {
                if (levelFilter !== 'ALL' && ex.levelId && ex.levelId !== levelFilter) return null;
                if (!ex.points.length) return null;
                const [x, y] = ex.points[0]!;
                const r = Math.max((ex.width ?? 32) * 0.28, 7);
                return (
                  <g key={ex.id} pointerEvents="none">
                    {ex.points.length >= 2 ? (
                      <polyline
                        points={ex.points.map(([px, py]) => `${px},${py}`).join(' ')}
                        fill="none"
                        stroke="rgba(76,195,138,0.5)"
                        strokeWidth={ex.width ?? 28}
                        strokeLinecap="round"
                      />
                    ) : null}
                    <circle cx={x} cy={y} r={r} fill="rgba(76,195,138,0.9)" />
                    <text x={x} y={y - r - 3} textAnchor="middle" className={styles.exitTx}>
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
                      pointerEvents="none"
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
                    pointerEvents="none"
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
                      pointerEvents="none"
                    >
                      <rect x={-26} y={-8} width={52} height={16} rx={2} className={styles.led} />
                      <text y={-12} textAnchor="middle" className={styles.furnTx}>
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
                      pointerEvents="none"
                    >
                      <rect
                        x={-7}
                        y={-10}
                        width={14}
                        height={20}
                        rx={2}
                        className={styles.speaker}
                      />
                    </g>
                  );
                }
                if (item.type === 'door') {
                  return (
                    <g
                      key={item.id}
                      transform={`translate(${item.x} ${item.y})`}
                      pointerEvents="none"
                    >
                      <rect x={-10} y={-4} width={20} height={8} rx={1} className={styles.door} />
                      <text y={-8} textAnchor="middle" className={styles.furnTx}>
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
                  <g key={f.id} pointerEvents="none">
                    <circle cx={f.x} cy={f.y} r={6} className={styles.focusDot} />
                    <text x={f.x} y={f.y - 10} textAnchor="middle" className={styles.furnTx}>
                      {f.label ?? 'Foco'}
                    </text>
                  </g>
                );
              })}

              <g
                onClick={onSeatClick}
                onKeyDown={onSeatKeyDown}
                onFocus={onSeatFocus}
                onBlur={() => setTip((t) => (t && t.x < 0 ? null : t))}
              >
                <SeatsLayer
                  seats={seats}
                  statusBySeat={statusBySeat}
                  selectedSet={selectedSet}
                  statusReady={statusReady}
                  focusSet={focusSet}
                  heatMode={heatMode}
                  priceRange={priceRange}
                  priceCap={priceCap}
                  sightlineBySeat={sightlineBySeat}
                  levelFilter={levelFilter}
                />
              </g>

              {/* Número en cada butaca cuando ya se ve grande (como en la maqueta): 16 px en pantalla, solo lo visible. */}
              {/* Butacas chicas (tablet): al menos lo elegido lleva su número, para confirmar «H 13 y 14» en el plano. */}
              {(focusSet ? scale * R * 2 >= 13 : scale >= 2) ||
              (focusSet && selectedSet.size > 0 && scale * R * 2 >= 12)
                ? (() => {
                    const todos = focusSet ? scale * R * 2 >= 13 : scale >= 2;
                    const el = viewportRef.current;
                    const vw = el?.clientWidth ?? 0;
                    const vh = el?.clientHeight ?? 0;
                    const x0 = -tx / scale;
                    const y0 = -ty / scale;
                    const x1 = x0 + vw / scale;
                    const y1 = y0 + vh / scale;
                    const out: React.ReactNode[] = [];
                    for (const st of seats) {
                      if (out.length > 600) break;
                      if (st.x < x0 || st.x > x1 || st.y < y0 || st.y > y1) continue;
                      if (levelFilter !== 'ALL' && (st.levelId ?? '') !== levelFilter) continue;
                      if (focusSet && !(st.offerId && focusSet.has(st.offerId))) continue;
                      const m = /(\d+)\D*$/.exec(st.label);
                      if (!m) continue;
                      const on = selectedSet.has(st.id);
                      if (!todos && !on) continue;
                      const libre =
                        isSellable(statusBySeat[st.id]) && statusBySeat[st.id] !== 'held';
                      if (!libre && !on) {
                        // Vendida: una × gris en lugar del número (maqueta «Vendido, con ×»).
                        const k = R * 0.42;
                        out.push(
                          <path
                            key={st.id}
                            d={`M${st.x - k},${st.y - k}L${st.x + k},${st.y + k}M${st.x + k},${st.y - k}L${st.x - k},${st.y + k}`}
                            className={styles.cruz}
                            strokeWidth={Math.max(1.4 / scale, R * 0.16)}
                            pointerEvents="none"
                          />
                        );
                        continue;
                      }
                      out.push(
                        <text
                          key={st.id}
                          x={st.x}
                          y={st.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={Math.max(8 / scale, R * 0.95)}
                          className={on ? styles.numSel : libre ? styles.num : styles.numOff}
                          pointerEvents="none"
                        >
                          {m[1]}
                        </text>
                      );
                    }
                    return out;
                  })()
                : null}

              {(focusSet ? [] : halos.rects).map((h) => (
                <rect
                  key={h.key}
                  className={styles.halo}
                  x={-(h.d + 14) / 2 - 4.5}
                  y={-10.5}
                  width={h.d + 14 + 9}
                  height={21}
                  rx={7}
                  transform={`translate(${h.cx} ${h.cy}) rotate(${h.ang})`}
                  pointerEvents="none"
                />
              ))}

              {/* Nombres de sección: con el recinto entero se ven los de cada bloque; al acercar, las filas. */}
              {focusSet
                ? map.sections.map((sec) => {
                    if (!sec.seats.length) return null;
                    if (levelFilter !== 'ALL' && (sec.levelId ?? '') !== levelFilter) return null;
                    const oferta = seatById.get(sec.seats[0]!.id)?.offerId;
                    if (oferta && focusSet.has(oferta)) return null;
                    let ax = 0;
                    let ay = 0;
                    for (const st of sec.seats) {
                      ax += st.x;
                      ay += st.y;
                    }
                    ax /= sec.seats.length;
                    ay /= sec.seats.length;
                    const vpEl = viewportRef.current;
                    const ancho = sec.name.length * 8.6 + 20;
                    if (vpEl) {
                      const sx = ax * scale + tx;
                      const sy = ay * scale + ty;
                      if (
                        sx - ancho / 2 < 8 ||
                        sx + ancho / 2 > vpEl.clientWidth - 8 ||
                        sy < 74 ||
                        sy > vpEl.clientHeight - 64
                      )
                        return null;
                    }
                    return (
                      <g
                        key={sec.id}
                        transform={`translate(${ax} ${ay}) scale(${1 / scale})`}
                        pointerEvents="none"
                      >
                        <rect
                          x={-ancho / 2}
                          y={-14}
                          width={ancho}
                          height={28}
                          rx={14}
                          className={styles.pastilla}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          className={styles.pastillaTx}
                          fontSize={16}
                        >
                          {sec.name}
                        </text>
                      </g>
                    );
                  })
                : null}
              {(() => {
                // Maqueta: el nombre al centro de su sección, sobre una píldora oscura; ninguno se encima con otro,
                // con el globo de lo elegido ni con la orilla del recuadro.
                if (focusSet || scale >= 0.9) return null;
                const vpEl = viewportRef.current;
                // Teléfono: los nombres de 16 px taparían medio recinto; las zonas ya están en los chips de arriba.
                if (vpEl && vpEl.clientWidth < 600) return null;
                const puestos: { x: number; y: number; w: number }[] = [];
                if (globo && halos.n > 0 && halos.globo) {
                  puestos.push({
                    x: halos.mx * scale + tx,
                    y: halos.my * scale + ty - 30,
                    w: halos.globo.length * 7.4 + 24,
                  });
                  // Y los discos de lo elegido.
                  for (const id of selected) {
                    const st = seatById.get(id);
                    if (st) puestos.push({ x: st.x * scale + tx, y: st.y * scale + ty, w: 30 });
                  }
                }
                return map.sections.map((sec) => {
                  if (!sec.seats.length) return null;
                  if (levelFilter !== 'ALL' && (sec.levelId ?? '') !== levelFilter) return null;
                  let sx = 0;
                  let sy = 0;
                  for (const st of sec.seats) {
                    sx += st.x;
                    sy += st.y;
                  }
                  const cx = sx / sec.seats.length;
                  const cy = sy / sec.seats.length;
                  const w = sec.name.length * 8.2 + 16;
                  const choca = (x: number, y: number) =>
                    puestos.some(
                      (o) => Math.abs(o.x - x) < (o.w + w) / 2 + 6 && Math.abs(o.y - y) < 32
                    );
                  // El rótulo se queda SOBRE su sección (revisión 24-12: «VIP» caía en Luneta Central y «Preferente
                  // Derecho» sobre VIP). Se prueba el centro y corrimientos chicos; cada punto tiene que caer encima de
                  // butacas de esa misma sección, si no se descarta. En una cuña curva el promedio puede quedar fuera
                  // de la banda: por eso se mide contra las butacas, no contra el recuadro.
                  const cerca = 14 / scale;
                  const sobreSeccion = (x: number, y: number) =>
                    sec.seats.some(
                      (st) => Math.abs(st.x - x) < cerca && Math.abs(st.y - y) < cerca
                    );
                  // Si el centro no cae sobre butacas, se ancla a la butaca más cercana al centro.
                  let ax = cx;
                  let ay = cy;
                  if (!sobreSeccion(cx, cy)) {
                    let best = Infinity;
                    for (const st of sec.seats) {
                      const d = (st.x - cx) ** 2 + (st.y - cy) ** 2;
                      if (d < best) {
                        best = d;
                        ax = st.x;
                        ay = st.y;
                      }
                    }
                  }
                  const pasos: Array<[number, number]> = [
                    [0, 0],
                    [0, 20],
                    [0, -20],
                    [24, 0],
                    [-24, 0],
                    [0, 36],
                    [0, -36],
                    [40, 16],
                    [-40, 16],
                    [40, -16],
                    [-40, -16],
                    [0, 52],
                    [0, -52],
                  ];
                  const hit = pasos.find(([ddx, ddy]) => {
                    const x = ax + ddx / scale;
                    const y = ay + ddy / scale;
                    return sobreSeccion(x, y) && !choca(x * scale + tx, y * scale + ty);
                  });
                  if (!hit) return null;
                  const lx = ax + hit[0] / scale;
                  const px = lx * scale + tx;
                  const py = (ay + hit[1] / scale) * scale + ty;
                  if (
                    vpEl &&
                    (px - w / 2 < 4 ||
                      px + w / 2 > vpEl.clientWidth - 4 ||
                      py < 16 ||
                      py > vpEl.clientHeight - 16)
                  )
                    return null;
                  puestos.push({ x: px, y: py, w });
                  const yy = ay + hit[1] / scale;
                  return (
                    <g key={sec.id} pointerEvents="none">
                      <rect
                        x={lx - w / 2 / scale}
                        y={yy - 12 / scale}
                        width={w / scale}
                        height={24 / scale}
                        rx={12 / scale}
                        className={styles.pastilla}
                      />
                      <text
                        x={lx}
                        y={yy}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className={styles.pastillaTx}
                        fontSize={16 / scale}
                      >
                        {sec.name}
                      </text>
                    </g>
                  );
                });
              })()}
              {/* Letras de fila: todas cuando cada fila ocupa lo bastante en pantalla; si no, solo las de lo elegido. */}
              {rowLabels.map((r) => {
                if (levelFilter !== 'ALL' && (r.levelId ?? '') !== levelFilter) return null;
                const on = selectedRows.has(r.fila);
                const enFoco = focusSet ? Boolean(r.offerId && focusSet.has(r.offerId)) : null;
                // Con una zona abierta: todas las letras de esa zona y ninguna de las demás.
                if (enFoco === false) return null;
                if (enFoco == null && !on && scale < 0.9) return null;
                // Recinto entero con globo («Fila A · 13 y 14»): el globo ya dice la fila (maqueta).
                if (enFoco == null && globo && halos.n > 0 && scale < 0.9) return null;
                if (enFoco && scale * R * 2 < 9) return null;
                // Maqueta: la letra a la altura de la butaca del extremo, hacia afuera en horizontal.
                const d = R + 13 / scale;
                const hx = r.ux === 0 ? 0 : Math.sign(r.ux);
                return (
                  <text
                    key={r.key}
                    x={r.x + hx * d}
                    y={r.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className={on ? `${styles.rowTx} ${styles.rowOn}` : styles.rowTx}
                    fontSize={16 / scale}
                    pointerEvents="none"
                  >
                    {r.row}
                  </text>
                );
              })}

              {/* Teléfono con la zona abierta: sin la versión agrandada (dos vecinas se encimaban en un solo blob). */}
              {scale * R < 9 && !(focusSet && (viewportRef.current?.clientWidth ?? 999) < 600)
                ? selected.map((id) => {
                    const st = seatById.get(id);
                    if (!st) return null;
                    const rr = 9 / scale;
                    return (
                      <g key={`grande-${id}`} pointerEvents="none" aria-hidden="true">
                        <circle
                          cx={st.x}
                          cy={st.y}
                          r={rr + 3 / scale}
                          className={styles.aro}
                          strokeWidth={3 / scale}
                        />
                        <circle
                          cx={st.x}
                          cy={st.y}
                          r={rr}
                          className={styles.sel}
                          strokeWidth={1.4 / scale}
                        />
                        {/* En la zona abierta la elegida agrandada repite su número (la capa grande tapaba el de abajo). */}
                        {/* Solo si caben (tablet en adelante): en teléfono los dos aros se enciman y se leía «143». */}
                        {focusSet && (viewportRef.current?.clientWidth ?? 0) >= 600 ? (
                          <text
                            x={st.x}
                            y={st.y}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={11 / scale}
                            className={styles.numSel}
                          >
                            {/(\d+)\D*$/.exec(st.label)?.[1] ?? ''}
                          </text>
                        ) : null}
                      </g>
                    );
                  })
                : null}
              {globo && halos.n > 0 && halos.globo
                ? (() => {
                    const sube = scale * R < 9 ? 7 / scale : 12;
                    const k = 1 / Math.max(scale, 0.05);
                    const w = Math.max(60, halos.globo.length * 7.4 + 20) * k;
                    // ¿La píldora de arriba pisaría la caja de «Escenario»? Entonces va debajo de lo elegido.
                    let abajo = false;
                    if (
                      stage &&
                      Number.isFinite(primeraFilaY) &&
                      (viewportRef.current?.clientWidth ?? 999) < 600
                    ) {
                      const base = Math.max(
                        stage.y + (stage.depth ?? 60),
                        primeraFilaY - R - 12 / scale
                      );
                      const ancho = Math.max(Math.min(stage.width, 200 / scale), 112 / scale);
                      const cx = stage.x + stage.width / 2;
                      const arriba = halos.my - sube - 40 * k;
                      abajo = arriba < base && Math.abs(halos.mx - cx) < ancho / 2 + w / 2;
                    }
                    return (
                      <Globo
                        x={halos.mx}
                        y={abajo ? halos.my + sube : halos.my - sube}
                        texto={halos.globo}
                        scale={scale}
                        abajo={abajo}
                      />
                    );
                  })()
                : null}
            </g>
          </svg>
          {/* Teléfono con la zona abierta: la vista recorta los extremos de la fila y con ellos su letra; una
              columna fija a la izquierda dice la fila de cada renglón visible (revisor, 25-12). */}
          {focusSet && (viewportRef.current?.clientWidth ?? 999) < 600
            ? (() => {
                const alto = viewportRef.current?.clientHeight ?? 0;
                // En un plano curvo los extremos de la fila suben: la letra se pone a la altura de la butaca de esa
                // fila que queda más cerca de la orilla izquierda de la vista, no al promedio de sus extremos.
                const porFila = new Map<
                  string,
                  { row: string; y: number; dx: number; on: boolean }
                >();
                const orilla = 48;
                for (const st of seats) {
                  if (!st.row || !st.offerId || !focusSet.has(st.offerId)) continue;
                  const sx = tx + st.x * scale;
                  if (sx < -40 || sx > 160) continue;
                  const k = `${st.sectionId}|${st.row}`;
                  const dx = Math.abs(sx - orilla);
                  const f = porFila.get(k);
                  if (!f || dx < f.dx)
                    porFila.set(k, { row: st.row, y: st.y, dx, on: selectedRows.has(k) });
                }
                return (
                  <div className={styles.filasTel} aria-hidden="true">
                    {[...porFila.entries()].map(([k, f]) => {
                      const y = ty + f.y * scale;
                      if (y < 12 || y > alto - 12) return null;
                      return (
                        <span
                          key={k}
                          className={
                            f.on ? `${styles.filaTel} ${styles.filaTelOn}` : styles.filaTel
                          }
                          style={{ top: y }}
                        >
                          {f.row}
                        </span>
                      );
                    })}
                  </div>
                );
              })()
            : null}
          {tip ? (
            <div
              className={tip.x < 0 ? `${styles.tip} ${styles.tipFixed}` : styles.tip}
              style={tip.x < 0 ? undefined : { left: tip.x + 14, top: tip.y + 14 }}
              role="status"
            >
              {tip.text}
            </div>
          ) : null}
        </div>
      )}

      {view3d ? null : (
        <div className={styles.foot}>
          <span className={styles.legend}>
            <span>
              <i className={styles.lgLibre} aria-hidden="true" />
              Libre
            </span>
            <span>
              <i className={styles.lgOcupado} aria-hidden="true" />
              Vendido<span className={styles.lgMas}>, con ×</span>
            </span>
            <span>
              <i className={styles.lgElegido} aria-hidden="true" />
              En esta venta
            </span>
          </span>
          {live ? null : (
            <span className={styles.liveOff} title={`${formatNumber(counts.available, 0)} libres`}>
              <i aria-hidden="true" />
              Actualiza cada 30 s
            </span>
          )}
        </div>
      )}
    </div>
  );
}
