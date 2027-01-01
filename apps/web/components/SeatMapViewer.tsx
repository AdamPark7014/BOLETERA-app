'use client';

import { formatNumber, formatPrice } from '@boletera/ui';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { offerTones } from '@/lib/zone-tones';
import { nombreDeNivel, zoneFamily } from '@/lib/zone-family';
import { precioFinal } from '@/lib/tienda/ficha';
import { detallePendiente, estadoZona, ocupacionZona } from '@/lib/tienda/disponibilidad';
import {
  flatSeats,
  normalizeSeatMap,
  calculateSightlines,
  projectTo2D,
  resolveGeometry,
  resolveOfferForSection,
  sectionBounds,
  buildEgressPathOverlays,
} from '@boletera/venue-engine';
import { useInventoryFeed } from '@/hooks/useInventoryFeed';
import { useMapGestures } from '@/hooks/useMapGestures';
import { AccessibleSeatPicker } from './seatmap/AccessibleSeatPicker';
import { buscarZona } from '@/lib/tienda/zona-elegida';
import { lugaresPorZona } from './seatmap/lugares-zona';
import { buildSectionShapes, pointInPolygon } from './seatmap/section-shapes';
import {
  computeRowEnds,
  drawSeatLayer,
  drawSectionLayer,
  mixColor,
  prepareCanvas,
  resolveDpr,
  type CanvasSize,
  type SectionPaint,
} from './seatmap/seat-renderer';
import {
  buildSeatGrid,
  estimateSeatPitch,
  measureSeatPitch,
  findNearestSeat,
  type SeatGrid,
} from './seatmap/spatial-index';
import type { RenderSeat, SeatStatus, ViewTransform } from './seatmap/types';
import styles from './SeatMapViewer.module.scss';

/**
 * Visor de butacas para recintos grandes (45.000 plazas, mayoría móvil 4G).
 *
 * ARQUITECTURA DE RENDER — SVG para lo estructural, canvas para lo masivo:
 *
 *   svg (base)     escenario, pasillos, obstáculos, escaleras, mobiliario
 *   canvas #1      polígonos de sección (capa «estática»: no la tocan los deltas)
 *   canvas #2      butacas
 *   svg (overlay)  salidas, rutas de egress, focos
 *
 * Antes había un `<circle>` por butaca: 45.000 nodos de DOM, que en un móvil de
 * gama media significa varios segundos de layout y un scroll inservible. Con
 * canvas el coste por frame lo marca lo que se ve, no el aforo.
 *
 * Y por debajo de un umbral de zoom NO se dibujan butacas: se pinta un polígono
 * por sección teñido por ocupación (~30 formas). Eso es lo que hace que el
 * recinto completo sea viable; las butacas aparecen al acercarse, que es
 * justamente cuando se pueden tocar.
 */

/** Por debajo de esto una butaca es un píxel de ruido: se pinta la sección. */
const MIN_SEAT_PX = 3.5;
/** La letra de fila (a los lados de cada fila) se lee desde butacas de ~11 px. */
const ROW_LABEL_SEAT_PX = 11;
/**
 * Selección por toque sólo cuando la butaca mide ≥24 px: es el mínimo de
 * objetivo táctil de WCAG 2.2 (2.5.8). Más alejado, tocar NAVEGA (acerca la
 * zona) en vez de seleccionar; y para seleccionar sin zoom está el selector
 * accesible, que es el «control equivalente» que admite el criterio.
 */
const SELECT_SEAT_PX = 24;
/**
 * Con ratón (puntero fino) basta una butaca de 13 px para elegir sin error:
 * el radio de toque sigue siendo de 12 px, así que el objetivo real es 24×24.
 */
const SELECT_SEAT_PX_FINE = 13;
/**
 * Tope de acercamiento: una butaca nunca pasa de ~30 px. Antes el tope era una
 * escala fija (×4) y en recintos con unidades grandes las butacas salían como
 * círculos de 45 px que tapaban la zona entera.
 */
const MAX_SEAT_PX = 30;
/** Al tocar una zona se encuadra con butacas medianas, viendo la zona completa. */
const SECTION_FIT_SEAT_PX = 20;
/** Radio de toque en px CSS: 12 de radio = objetivo de 24×24. */
const TOUCH_RADIUS_PX = 12;
/**
 * Tienda en grande, con dedo: cada butaca acercada ofrece 44 px sin encimarse (paso ≈ 46 px). Se elige desde un paso de
 * ~40 px; más lejos, tocar acerca.
 */
const DEDO = { maxima: 40, elegir: 34.4, acercar: 39.6, radio: 22 };
/** Dorado de la butaca elegida en la tienda en grande: se distingue del champaña de las libres por el aro y la palomita. */
const ELEGIDA_GRANDE = '#E9B949';
/**
 * El heat de vista raycastea butaca a butaca: por encima de esto bloquea el
 * hilo principal durante segundos. Se deshabilita en recintos grandes.
 */
const SIGHTLINE_MAX_SEATS = 12_000;
/** Duración del latido de una butaca perdida en un 409. */
const CONFLICT_PULSE_MS = 6000;

type Offer = {
  id: string;
  zone: string;
  name?: string;
  basePrice: string;
  remainingQuantity?: number | null;
  isAvailable?: boolean | null;
  allInPrice?: number;
};

export type SelectedSeatInfo = {
  seatId: string;
  label: string;
  sectionName: string;
  sectionSlug: string;
  price: number;
  /** Precio final con cargos, el que se enseña; `price` es el base que viaja al carrito. */
  shownPrice?: number;
  offerId: string;
};

/**
 * `accessible` vive en `Seat` (BD) pero todavía no está tipado en
 * `SeatMapSeat` del snapshot, así que se lee de las formas en que hoy puede
 * llegar. Ver nota de entrega: en cuanto `packages/shared` lo tipe, esto se
 * queda en una sola línea.
 */
function readAccessible(
  seat: { tier?: string; metadata?: Record<string, unknown> },
  sectionIsAccessible: boolean
): boolean {
  const meta = seat.metadata;
  if (meta) {
    if (typeof meta.accessible === 'boolean') return meta.accessible;
    if (meta.wheelchair === true || meta.pmr === true) return true;
  }
  const raw = (seat as { accessible?: unknown }).accessible;
  if (typeof raw === 'boolean') return raw;
  const tier = String(seat.tier ?? '').toLowerCase();
  if (tier === 'accessible' || tier === 'pmr' || tier === 'wheelchair') return true;
  return sectionIsAccessible;
}

const ACCESSIBLE_NAME = /accesib|pmr|movilidad|silla de ruedas|wheelchair/i;

function shorten(text: string, max = 16): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function SeatMapViewer({
  eventId,
  mapData,
  selected,
  onToggle,
  onClear,
  offers = [],
  maxSelect = 8,
  currency = 'MXN',
  heatDefault = false,
  focusZone,
  conflictSeatIds,
  resyncToken = 0,
  acercarA,
  compact = false,
  grande = false,
  vistaPrevia = false,
  onAbrir,
  tones: tonesProp,
  controls,
  onPickGaZone,
  colorMode = 'precio',
  abrirAccesibles = false,
  onAbrirAccesiblesListo,
  clave,
}: {
  /** Clave de colores (zona, precio y ocupado): va en su renglón, entre los niveles y el lienzo. */
  clave?: ReactNode;
  /**
   * «Necesito un lugar accesible» (panel de selección): abre «Elegir por lista» con el filtro de accesibles
   * puesto y lleva el foco ahí. El visor avisa con `onAbrirAccesiblesListo` para que la petición no se repita.
   */
  abrirAccesibles?: boolean;
  onAbrirAccesiblesListo?: () => void;
  /** Tocar una zona de pie (pista general, sin butacas): el llamador pasa a compra por cantidad. */
  onPickGaZone?: (zone: { slug: string; name: string }) => void;
  eventId: string;
  mapData: unknown;
  selected: string[];
  onToggle: (seatId: string) => void;
  onClear?: () => void;
  offers?: Offer[];
  maxSelect?: number;
  currency?: string;
  heatDefault?: boolean;
  /** Offer zone / section slug to pre-filter the map */
  focusZone?: string | null;
  /** Butacas perdidas en un 409: se señalan en el mapa en vez de fallar en silencio. */
  conflictSeatIds?: readonly string[];
  /** Cambiar este número fuerza una resincronización del inventario. */
  resyncToken?: number;
  /** Butacas que se acaban de proponer: el plano se acerca a ellas (otra lista, otro acercamiento). */
  acercarA?: readonly string[];
  /**
   * Compra pública: controles flotantes sobre el mapa (zoom, encajar,
   * accesibles, vista, salidas) en vez de la barra y la fila de secciones;
   * la zona se elige en la lista de opciones de al lado.
   */
  compact?: boolean;
  /** Tienda «en grande»: 44 px de dedo al acercar y la butaca elegida en dorado. */
  grande?: boolean;
  /** Mini plano de la ficha: sin la lista de respaldo; tocarlo lleva a elegir lugares. */
  vistaPrevia?: boolean;
  /** Solo en vista previa: el plano es un acceso, cualquier toque (o Enter) lleva a elegir lugares. */
  onAbrir?: () => void;
  /** Color de cada zona (id de oferta → hex). Sin esto, la paleta por escalón de precio de siempre. */
  tones?: ReadonlyMap<string, string>;
  /** Botones extra para la pila flotante (p. ej. 3D). */
  controls?: ReactNode;
  /**
   * `precio`: cada butaca libre lleva el color de su zona. `ocupacion`: las libres van en champaña y cada zona de
   * lejos se apaga hacia el gris según lo vendido, para ver dónde queda lugar de un vistazo.
   */
  colorMode?: 'precio' | 'ocupacion';
}) {
  // ---------------------------------------------------------------------------
  // Geometría (idéntica a la versión SVG: aquí no se re-maqueta nada)
  // ---------------------------------------------------------------------------
  const map = useMemo(() => normalizeSeatMap(mapData), [mapData]);
  const scene = useMemo(() => resolveGeometry(map), [map]);
  const projected = useMemo(() => projectTo2D(scene), [scene]);
  const bounds = useMemo(() => projected.bounds, [projected.bounds]);

  const sectionMeta = useMemo(() => {
    const m = new Map<
      string,
      { slug: string; name: string; accessible: boolean; color?: string }
    >();
    for (const sec of map.sections) {
      m.set(sec.id, {
        slug: sec.slug,
        name: sec.name,
        color: sec.color,
        accessible: ACCESSIBLE_NAME.test(`${sec.slug} ${sec.name}`),
      });
    }
    return m;
  }, [map.sections]);

  const priceOf = useCallback(
    (sectionId: string) => {
      const meta = sectionMeta.get(sectionId);
      const offer = resolveOfferForSection(offers, meta?.slug ?? '', meta?.name);
      return offer ? Number(offer.basePrice) : 0;
    },
    [offers, sectionMeta]
  );

  /** Precio que se enseña: el final con cargos, el mismo de la lista «Zonas» (el base queda para el carrito). */
  const shownPriceOf = useCallback(
    (sectionId: string) => {
      const meta = sectionMeta.get(sectionId);
      const offer = resolveOfferForSection(offers, meta?.slug ?? '', meta?.name) as
        | Offer
        | undefined;
      return offer ? precioFinal(offer) : 0;
    },
    [offers, sectionMeta]
  );

  const offerIdOf = useCallback(
    (sectionId: string) => {
      const meta = sectionMeta.get(sectionId);
      return resolveOfferForSection(offers, meta?.slug ?? '', meta?.name)?.id ?? '';
    },
    [offers, sectionMeta]
  );

  /**
   * Array plano de butacas listas para pintar. Todo lo caro (precio, oferta,
   * accesibilidad) se resuelve UNA vez aquí; el bucle de dibujo sólo lee.
   */
  const seats: RenderSeat[] = useMemo(() => {
    const byId = new Map(flatSeats(scene.map).map((s) => [s.id, s]));
    return projected.seats.map((p) => {
      const full = byId.get(p.id);
      const meta = sectionMeta.get(p.sectionId);
      return {
        id: p.id,
        sectionId: p.sectionId,
        sectionName: full?.sectionName ?? meta?.name ?? p.sectionId,
        levelId: p.levelId ?? full?.levelId,
        x: p.x,
        y: p.y,
        rotation: p.rotation ?? 0,
        label: p.label,
        row: p.row ?? full?.row,
        color: '#17171A',
        accessible: readAccessible(
          { tier: p.tier, metadata: full?.metadata },
          meta?.accessible ?? false
        ),
        blocked: Boolean(p.visibility?.blocked),
        restricted: Boolean(p.visibility?.restrictedView),
        premium: Boolean(p.visibility?.premiumView),
        price: priceOf(p.sectionId),
        shownPrice: shownPriceOf(p.sectionId),
        offerId: offerIdOf(p.sectionId),
      } satisfies RenderSeat;
    });
  }, [projected.seats, scene.map, sectionMeta, priceOf, shownPriceOf, offerIdOf]);

  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < seats.length; i++) m.set(seats[i].id, i);
    return m;
  }, [seats]);

  const seatIndexesBySection = useMemo(() => {
    const m = new Map<string, number[]>();
    for (let i = 0; i < seats.length; i++) {
      const list = m.get(seats[i].sectionId);
      if (list) list.push(i);
      else m.set(seats[i].sectionId, [i]);
    }
    return m;
  }, [seats]);

  const seatPitch = useMemo(
    () => measureSeatPitch(seats, estimateSeatPitch(seats.length, bounds)),
    [seats, bounds]
  );
  const grid: SeatGrid = useMemo(() => buildSeatGrid(seats, bounds), [seats, bounds]);
  const sectionShapes = useMemo(
    () => buildSectionShapes(map.sections, seats, seatPitch, grande),
    [map.sections, seats, seatPitch, grande]
  );

  const stage = useMemo(() => {
    if (projected.stage) return projected.stage;
    const width = bounds.width * 0.42;
    return { x: bounds.minX + (bounds.width - width) / 2, y: bounds.minY - 34, width };
  }, [projected.stage, bounds]);
  /** Fondo y tipo del escenario (cancha en estadios). Mapas viejos: barra de 20. */
  const stageDepth = (stage as { depth?: number }).depth ?? 20;
  const stageIsField = (stage as { kind?: string }).kind === 'field';
  const stageIsDirt = stageIsField && (stage as { surface?: string }).surface === 'dirt';
  const stageName = stageIsDirt ? 'Pista' : stageIsField ? 'Cancha' : 'Escenario';

  /**
   * Encuadre: lo que de verdad se dibuja (butacas, zonas y escenario), no el
   * lienzo declarado del recinto, que en estadios trae mucho vacío y dejaba el
   * plano diminuto.
   */
  const fitBounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const add = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };
    for (const seat of seats) add(seat.x, seat.y);
    for (const shape of sectionShapes) for (const [x, y] of shape.points) add(x, y);
    add(stage.x, stage.y);
    add(stage.x + stage.width, stage.y + stageDepth);
    if (!Number.isFinite(minX)) return bounds;
    const pad = Math.max(seatPitch, 4);
    return {
      minX: minX - pad,
      minY: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    };
  }, [seats, sectionShapes, stage, stageDepth, bounds, seatPitch]);

  /** Margen del encuadre según el ancho disponible. */
  const fitPadding = () => {
    // Vista previa (ficha del evento): sin controles encima, el plano llena todo el recuadro.
    if (vistaPrevia) return { x: 8, top: 8, bottom: 8 };
    const w = gestures.containerRef.current?.clientWidth ?? 800;
    // Tienda en grande: los controles van en su propia barra, fuera del lienzo.
    if (grande) return w < 520 ? { x: 4, top: 8, bottom: 8 } : { x: 20, top: 20, bottom: 20 };
    // En el teléfono los controles van en fila arriba: el plano se encuadra debajo de ellos.
    return w < 520 ? { x: 10, top: 60, bottom: 24 } : { x: 20, top: 20, bottom: 20 };
  };
  /** Tienda en grande, teléfono: a lo ancho y, si aun así queda chico, hasta 1.25 veces (las puntas se arrastran). */
  const encuadre = () => {
    const el = gestures.containerRef.current;
    // Un plano solo de zonas cabe entero: acercarlo cortaba las de las orillas.
    if (!grande || vistaPrevia || !el || el.clientWidth >= 520 || !seats.length) return fitBounds;
    const alto = (fitBounds.height * el.clientWidth) / fitBounds.width;
    const veces = Math.min(1.25, Math.max(1, (el.clientHeight * 0.55) / alto));
    const width = fitBounds.width / veces;
    return { ...fitBounds, minX: fitBounds.minX + (fitBounds.width - width) / 2, width };
  };
  /** Mientras el usuario no mueva el mapa, se reencuadra al cambiar el tamaño. */
  const autoFitRef = useRef(true);

  // ---------------------------------------------------------------------------
  // Estado de UI
  // ---------------------------------------------------------------------------
  const [levelFilter, setLevelFilter] = useState<string | 'ALL'>('ALL');
  const [sectionFilter, setSectionFilter] = useState<string | 'ALL'>('ALL');
  const [heatMode, setHeatMode] = useState<'off' | 'price' | 'view'>(heatDefault ? 'price' : 'off');
  const [showEgress, setShowEgress] = useState(false);
  const [priceCap, setPriceCap] = useState<number | null>(null);
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [listaAbierta, setListaAbierta] = useState(false);
  const listaRef = useRef<HTMLDetailsElement>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [, setViewScale] = useState(1);
  const [toolsOpen, setToolsOpen] = useState(false);

  // Petición de fuera: filtro de accesibles + lista a la vista. La lista se pinta un cuadro después de abrirse.
  useEffect(() => {
    if (!abrirAccesibles) return;
    setAccessibleOnly(true);
    setListaAbierta(true);
    const marco = requestAnimationFrame(() => {
      const lista = listaRef.current;
      if (lista) {
        const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        lista.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'center' });
        lista
          .querySelector<HTMLInputElement>('input[type="checkbox"]')
          ?.focus({ preventScroll: true });
      }
      onAbrirAccesiblesListo?.();
    });
    return () => cancelAnimationFrame(marco);
  }, [abrirAccesibles, onAbrirAccesiblesListo]);
  const [panning, setPanning] = useState(false);
  const [ready, setReady] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const feed = useInventoryFeed(eventId);
  // Sin dato todavía no es «ocupado»: mientras falta detalle el plano se ve en espera, no agotado.
  const pendiente = detallePendiente({
    cargando: feed.loadingDetail,
    recibidos: feed.loadedTickets,
    total: feed.aggregates?.totalTickets ?? null,
  });
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const conflictIndexes = useMemo(
    () => (conflictSeatIds ?? []).map((id) => indexById.get(id) ?? -1).filter((i) => i >= 0),
    [conflictSeatIds, indexById]
  );
  const conflictUntilRef = useRef(0);

  const tones = useMemo(() => tonesProp ?? offerTones(offers), [tonesProp, offers]);

  const priceRange = useMemo(() => {
    const prices = map.sections
      .map((s) => priceOf(s.id))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!prices.length) return { min: 0, max: 0 };
    return { min: Math.min(...prices), max: Math.max(...prices) };
  }, [map.sections, priceOf]);

  useEffect(() => {
    if (priceCap == null && priceRange.max > 0) setPriceCap(priceRange.max);
  }, [priceRange.max, priceCap]);

  const feedResync = feed.resync;
  useEffect(() => {
    if (!resyncToken) return;
    feedResync();
  }, [resyncToken, feedResync]);

  const sightlineBySeat = useMemo(() => {
    if (heatMode !== 'view' || seats.length > SIGHTLINE_MAX_SEATS) return null;
    const result = calculateSightlines(scene, {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
    return new Map(result.scores.map((s) => [s.seatId, s.score]));
  }, [heatMode, scene, levelFilter, seats.length]);

  const egressOverlay = useMemo(() => {
    if (!showEgress) return null;
    return buildEgressPathOverlays(scene, {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
  }, [showEgress, scene, levelFilter]);

  const levels = useMemo(() => {
    const list = [...(map.venue?.levels ?? [])];
    list.sort((a, b) => a.zIndex - b.zIndex);
    return list;
  }, [map.venue?.levels]);

  // El nivel se llama como sus zonas en la lista de precios: «Platea», no «Nivel 100».
  const seccionesDe = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of map.sections) {
      const id = s.levelId ?? '';
      const lista = m.get(id);
      if (lista) lista.push(s.name);
      else m.set(id, [s.name]);
    }
    return m;
  }, [map.sections]);

  const visibleSections = useMemo(() => {
    if (levelFilter === 'ALL') return map.sections;
    return map.sections.filter((s) => (s.levelId ?? '') === levelFilter);
  }, [map.sections, levelFilter]);

  const highlightEgressSectionId = useMemo(() => {
    if (!egressOverlay?.paths.length) return null;
    if (sectionFilter !== 'ALL') return sectionFilter;
    if (selected.length) {
      const idx = indexById.get(selected[0]);
      if (idx != null) return seats[idx].sectionId;
    }
    return egressOverlay.paths[0]?.sectionId ?? null;
  }, [egressOverlay, sectionFilter, selected, indexById, seats]);

  useEffect(() => {
    if (!focusZone) return;
    const match = buscarZona(map.sections, focusZone, (s) => s.slug);
    if (match) setSectionFilter(match.id);
  }, [focusZone, map.sections]);

  // ---------------------------------------------------------------------------
  // Estado por butaca
  // ---------------------------------------------------------------------------
  const statusAt = useCallback(
    (index: number): SeatStatus => {
      const seat = seats[index];
      if (selectedSet.has(seat.id)) return 'selected';
      if (seat.blocked) return 'blocked';
      return feed.statusRef.current.get(seat.id) ?? 'unknown';
    },
    [seats, selectedSet, feed.statusRef]
  );

  const dimmedAt = useCallback(
    (index: number): boolean => {
      const seat = seats[index];
      if (levelFilter !== 'ALL' && (seat.levelId ?? '') !== levelFilter) return true;
      if (sectionFilter !== 'ALL' && seat.sectionId !== sectionFilter) return true;
      if (priceCap != null && seat.price > priceCap) return true;
      if (accessibleOnly && !seat.accessible) return true;
      return false;
    },
    [seats, levelFilter, sectionFilter, priceCap, accessibleOnly]
  );

  /** Color de la zona de una sección: el mismo punto de color de la lista «Zonas». */
  const zoneTone = useCallback(
    (sectionId: string): string => {
      const meta = sectionMeta.get(sectionId);
      const offer = resolveOfferForSection(offers, meta?.slug ?? '', meta?.name);
      return (offer && tones.get(offer.id)) || meta?.color || '#8EAFD0';
    },
    [sectionMeta, offers, tones]
  );

  /**
   * Zonas apagadas (otra zona elegida, otro nivel…): se ven en el color de su zona, un poco más oscuras, no como un hueco
   * negro ni café; así el recinto sigue leyéndose entero con los mismos colores vivos en la ficha y en Elegir lugares.
   * Se calcula una vez por sección.
   */
  const dimTone = useMemo(() => {
    const m = new Map<string, string>();
    for (const id of sectionMeta.keys()) {
      m.set(
        id,
        mixColor(colorMode === 'ocupacion' ? CHAMPANA_LIBRE : zoneTone(id), '#101012', DIM_ZONA)
      );
    }
    return m;
  }, [sectionMeta, zoneTone, colorMode]);

  const fillAt = useCallback(
    (index: number, status: SeatStatus, dimmed: boolean): string => {
      const seat = seats[index];
      // Regla de Adam (14-12-2026, «era al revés, grises ocupados, color libres»): libre con el color de su zona,
      // ocupado en gris. Blanco solo en «Tu selección».
      if (status === 'selected') return grande ? ELEGIDA_GRANDE : '#FFFFFF';
      if (dimmed) return dimTone.get(seat.sectionId) ?? '#141416';
      if (status === 'unknown') return (pendiente && dimTone.get(seat.sectionId)) || '#1C1C1F';
      if (status === 'blocked') return '#2A2A2E';
      if (status === 'sold' || status === 'held') return TAKEN_GRAY;
      if (colorMode === 'ocupacion') return CHAMPANA_LIBRE;
      // «Vista»: calidad de visión del asiento sobre rampa neutra.
      const score = heatMode === 'view' ? sightlineBySeat?.get(seat.id) : undefined;
      if (typeof score === 'number') {
        const t = score > 1 ? score / 100 : score;
        return mixColor('#2A323C', '#E3E8EC', Math.max(0, Math.min(1, t)));
      }
      return zoneTone(seat.sectionId);
    },
    [seats, zoneTone, heatMode, sightlineBySeat, colorMode, dimTone, pendiente, grande]
  );

  /**
   * Conteos globales + por sección en UNA sola pasada.
   * Se recalcula con `feed.version`, que llega agrupado (máx. 5 veces/s), así
   * que el barrido de 45.000 butacas ocurre como mucho 5 veces por segundo y
   * no una vez por delta.
   */
  const derived = useMemo(() => {
    const statuses = feed.statusRef.current;
    let available = 0;
    let held = 0;
    let sold = 0;
    let accessibleFree = 0;
    const bySection = new Map<string, { free: number; total: number; sinConfirmar: number }>();

    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i];
      const status: SeatStatus = selectedSet.has(seat.id)
        ? 'selected'
        : seat.blocked
          ? 'blocked'
          : (statuses.get(seat.id) ?? 'unknown');

      const stat = bySection.get(seat.sectionId) ?? { free: 0, total: 0, sinConfirmar: 0 };
      stat.total += 1;
      if (status === 'available') stat.free += 1;
      if (status === 'unknown') stat.sinConfirmar += 1;
      bySection.set(seat.sectionId, stat);

      if (dimmedAt(i)) continue;
      if (status === 'available') {
        available += 1;
        if (seat.accessible) accessibleFree += 1;
      } else if (status === 'held') held += 1;
      else if (status === 'sold' || status === 'blocked') sold += 1;
    }
    return {
      counts: { available, held, sold, accessibleFree },
      bySection,
      conocidas: statuses.size,
    };
    // `feed.version` no se usa dentro pero es la señal de que statusRef cambió. `pendiente` va para recontar al
    // terminar la carga: la última página puede llegar antes de que suba `version` (va agrupada) y su zona
    // saldría «Agotada» por un instante.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seats, selectedSet, dimmedAt, feed.version, pendiente]);

  const lugares = useMemo(() => lugaresPorZona(scene.map), [scene.map]);
  const sectionPaints: SectionPaint[] = useMemo(() => {
    return sectionShapes.map((shape) => {
      const mapped = derived.bySection.get(shape.id);
      // Zona sin butacas dibujadas (pista de pie, admisión general): no está «agotada» por no tener asientos en
      // el plano; manda lo que diga su oferta, igual que en la lista «Zonas».
      const meta = sectionMeta.get(shape.id);
      const offer = mapped
        ? undefined
        : (resolveOfferForSection(offers, meta?.slug ?? '', meta?.name) as Offer | undefined);
      const offerOpen = !!offer && offer.isAvailable !== false && offer.remainingQuantity !== 0;
      const stat =
        mapped ??
        (offerOpen
          ? {
              free: offer?.remainingQuantity ?? 1,
              total: Math.max(shape.seatCount, offer?.remainingQuantity ?? 1),
            }
          : { free: 0, total: shape.seatCount });
      const sinConfirmar = mapped?.sinConfirmar ?? 0;
      const estado = estadoZona({ libres: stat.free, sinConfirmar, pendiente });
      const occupancy = mapped
        ? ocupacionZona({ libres: stat.free, total: stat.total, sinConfirmar, pendiente })
        : offerOpen
          ? 0
          : 1;
      const dimmed =
        (levelFilter !== 'ALL' && (shape.levelId ?? '') !== levelFilter) ||
        (sectionFilter !== 'ALL' && sectionFilter !== shape.id);
      const price = shownPriceOf(shape.id);
      return {
        shape,
        // Alejado: color de la zona si hay lugar (se apaga un poco conforme se llena, sin perder el tono de la
        // lista «Zonas») y gris cuando está agotada.
        fill:
          estado === 'pendiente'
            ? // En espera: su color apagado, nunca el gris de «ocupado».
              mixColor(
                colorMode === 'ocupacion' ? CHAMPANA_LIBRE : zoneTone(shape.id),
                '#101012',
                0.5
              )
            : colorMode === 'ocupacion'
              ? mixColor(CHAMPANA_LIBRE, TAKEN_GRAY, occupancy >= 1 ? 1 : occupancy * 0.9)
              : mixColor(zoneTone(shape.id), TAKEN_GRAY, occupancy >= 1 ? 1 : occupancy * 0.4),
        outline: sectionFilter === shape.id ? '#FFFFFF' : '#000000',
        dimmed,
        // «Gradería 2do nivel · 204» se rotula «204»: decenas de secciones no caben con nombre.
        title: zoneFamily(shape.name).code ?? shorten(shape.name, 32),
        subtitle:
          estado === 'libre'
            ? price
              ? mapped
                ? `desde ${formatPrice(price)}`
                : formatPrice(price)
              : `${stat.free} libres`
            : estado === 'pendiente'
              ? // En grande lo dice el aviso de arriba; repetido en cada sección parecía una falla.
                grande
                ? ''
                : 'Cargando…'
              : 'Agotada',
        // Trama diagonal además del color: el «agotado» no puede depender solo
        // del tono (WCAG 1.4.1).
        hatched: stat.total > 0 && estado === 'agotada',
        lugares: lugares.get(shape.id),
      } satisfies SectionPaint;
    });
  }, [
    sectionShapes,
    lugares,
    derived.bySection,
    zoneTone,
    shownPriceOf,
    levelFilter,
    sectionFilter,
    sectionMeta,
    offers,
    colorMode,
    pendiente,
  ]);

  /**
   * Firma de los colores de las zonas: si llegan tarde (ofertas y tonos se cargan aparte) o cambian con el llenado, la
   * capa de secciones se repinta aunque ya se vean butacas. Sin esto se quedaba con los colores del primer pintado
   * (apagados y cafés) en cuanto las butacas estaban a la vista.
   */
  const fillSig = useMemo(
    () => sectionPaints.map((p) => `${p.fill}${p.subtitle}${p.dimmed ? 'd' : ''}`).join(','),
    [sectionPaints]
  );
  const paintKey = `${colorMode}|${sectionFilter}|${levelFilter}|${fillSig}`;

  // ---------------------------------------------------------------------------
  // Canvas + gestos
  // ---------------------------------------------------------------------------
  const sectionCanvasRef = useRef<HTMLCanvasElement>(null);
  const seatCanvasRef = useRef<HTMLCanvasElement>(null);
  const svgBaseGroupRef = useRef<SVGGElement>(null);
  const svgOverlayGroupRef = useRef<SVGGElement>(null);
  /** Plano chico de orientación: el recuadro marca lo que se está viendo. */
  const miniRef = useRef<HTMLButtonElement>(null);
  const miniVistaRef = useRef<SVGRectElement>(null);
  const conMini = compact && !vistaPrevia;
  const sizeRef = useRef<CanvasSize>({ width: 0, height: 0, dpr: 1 });
  const sectionCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const seatCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  /** Firma del último pintado de la capa de secciones (para no repetirlo). */
  const sectionSigRef = useRef('');

  const rowEnds = useMemo(
    () => computeRowEnds(seats, seatPitch, grande ? 1 : undefined),
    [seats, seatPitch, grande]
  );

  /** Todo lo que necesita el frame, en un ref: el rAF no debe cerrar sobre el render. */
  const drawRef = useRef({
    rowEnds,
    seats,
    grid,
    sectionPaints,
    statusAt,
    dimmedAt,
    fillAt,
    seatPitch,
    focusedIndex,
    conflictIndexes,
    accessibleOnly,
    vistaPrevia,
    compact,
    paintKey,
    aro: grande ? '#F6DFA4' : undefined,
    fitBounds,
  });
  drawRef.current = {
    rowEnds,
    seats,
    grid,
    sectionPaints,
    statusAt,
    dimmedAt,
    fillAt,
    seatPitch,
    focusedIndex,
    conflictIndexes,
    accessibleOnly,
    vistaPrevia,
    compact,
    paintKey,
    aro: grande ? '#F6DFA4' : undefined,
    fitBounds,
  };

  const gesturesRef = useRef<{ requestFrame: () => void } | null>(null);
  /** Última tanda de polígonos pintada: si no cambió, la capa no se repinta. */
  const lastPaintsRef = useRef<SectionPaint[] | null>(null);

  const draw = useCallback((view: ViewTransform) => {
    const size = sizeRef.current;
    if (!size.width || !size.height) return;
    const st = drawRef.current;

    // Los SVG se mueven con el mismo transform, aplicado a mano: pasarlo por
    // estado de React costaría un render por frame de arrastre.
    const transform = `translate(${view.tx} ${view.ty}) scale(${view.scale})`;
    svgBaseGroupRef.current?.setAttribute('transform', transform);
    svgOverlayGroupRef.current?.setAttribute('transform', transform);

    if (miniRef.current && miniVistaRef.current) {
      // Solo sale cuando ya no cabe el recinto: entonces hace falta saber dónde quedó el escenario.
      const b = st.fitBounds;
      const x = Math.max(b.minX, -view.tx / view.scale);
      const y = Math.max(b.minY, -view.ty / view.scale);
      const ancho = Math.min(b.minX + b.width, (size.width - view.tx) / view.scale) - x;
      const alto = Math.min(b.minY + b.height, (size.height - view.ty) / view.scale) - y;
      const r = miniVistaRef.current;
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', String(Math.max(0, ancho)));
      r.setAttribute('height', String(Math.max(0, alto)));
      const acercado = ancho * alto < b.width * b.height * 0.45;
      miniRef.current.toggleAttribute('data-visto', acercado);
      // Acercado, el plano se desvanece arriba y abajo: las filas que siguen no se ven partidas por la mitad.
      seatCanvasRef.current?.toggleAttribute('data-acercado', acercado);
      sectionCanvasRef.current?.toggleAttribute('data-acercado', acercado);
    }

    const seatPx = st.seatPitch * view.scale * 0.86;
    const showSeats = st.seats.length > 0 && seatPx >= MIN_SEAT_PX;

    // Capa de secciones. Se repinta cuando cambia la transformación o los
    // filtros; con un delta del SSE sólo se repinta si las zonas SON la vista
    // (zoom bajo), porque ahí el «N libres» es la información principal.
    // Cuando ya se ven butacas, la mancha de zona es fondo al 22 % de opacidad
    // y no merece 30 polígonos + texto por cada cambio de estado: en ese caso
    // el delta toca únicamente la capa de butacas.
    const sig = `${view.scale.toFixed(4)}|${Math.round(view.tx)}|${Math.round(view.ty)}|${showSeats ? 1 : 0}|${size.width}x${size.height}|${st.paintKey}`;
    const transformChanged = sig !== sectionSigRef.current;
    const paintsChanged = st.sectionPaints !== lastPaintsRef.current;
    const sectionCtx = sectionCtxRef.current;
    if (sectionCtx && (transformChanged || (paintsChanged && !showSeats))) {
      sectionSigRef.current = sig;
      lastPaintsRef.current = st.sectionPaints;
      drawSectionLayer(sectionCtx, size, view, st.sectionPaints, {
        // Con butacas a la vista, el nombre de la zona estorba encima de ellas: va en la lista. En la vista previa
        // de un teléfono las placas taparían zonas enteras: la lista de debajo ya dice cuál es cuál.
        showLabels: !showSeats && !(st.vistaPrevia && size.width < 560),
        faded: showSeats,
        // Vista de la tienda: la mancha de cada zona se lee (el recinto se distingue por colores) y una zona
        // apagada sigue teniendo su color, muy por encima de una butaca ocupada.
        fadedAlpha: 0.36,
        dimFactor: 0.8,
        rotuloImpreso: Boolean(st.aro),
        holgura: showSeats ? st.seatPitch * 0.45 : 0,
      });
    }

    const seatCtx = seatCtxRef.current;
    if (!seatCtx) return;
    if (!showSeats) {
      seatCtx.clearRect(0, 0, size.width, size.height);
      return;
    }

    const now = performance.now();
    const conflictActive = now < conflictUntilRef.current && st.conflictIndexes.length > 0;
    drawSeatLayer(seatCtx, size, view, {
      seats: st.seats,
      grid: st.grid,
      statusAt: st.statusAt,
      dimmedAt: st.dimmedAt,
      fillAt: st.fillAt,
      seatPx,
      focusedIndex: st.focusedIndex,
      conflictIndexes: conflictActive ? st.conflictIndexes : [],
      conflictPhase: (now % 1200) / 1200,
      accessibleOnly: st.accessibleOnly,
      showLabels: seatPx >= ROW_LABEL_SEAT_PX,
      rowEnds: st.rowEnds,
      aro: st.aro,
    });
    // El latido del conflicto necesita frames continuos mientras dura.
    if (conflictActive) gesturesRef.current?.requestFrame();
  }, []);

  const minScale = useMemo(() => {
    // Nunca por debajo de lo que hace falta para ver el recinto entero.
    const fit = Math.min(1, 320 / Math.max(fitBounds.width, fitBounds.height));
    return Math.max(fit * 0.5, 0.02);
  }, [fitBounds.width, fitBounds.height]);

  const conDedoGrande = useMemo(
    () =>
      grande && typeof window !== 'undefined' && !window.matchMedia?.('(pointer: fine)').matches,
    [grande]
  );

  const maxScale = useMemo(() => {
    // Tope por tamaño de butaca en pantalla, no por una escala fija: así el
    // acercamiento máximo se ve igual en un teatro o en un estadio.
    const tope = conDedoGrande ? DEDO.maxima : MAX_SEAT_PX;
    return Math.max(minScale * 1.5, tope / (seatPitch * 0.86));
  }, [seatPitch, minScale, conDedoGrande]);

  /** Umbral de selección según el puntero: ratón preciso o dedo. */
  const selectSeatPx = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return SELECT_SEAT_PX;
    if (window.matchMedia('(pointer: fine)').matches) return SELECT_SEAT_PX_FINE;
    return grande ? DEDO.elegir : SELECT_SEAT_PX;
  }, [grande]);
  /** Tamaño de butaca al que acerca el toque sobre una zona. */
  const acercarSeatPx = conDedoGrande ? DEDO.acercar : selectSeatPx + 4;

  /**
   * Los handlers necesitan `gestures` y `gestures` necesita los handlers.
   * Se rompe el ciclo con un ref: el hook recibe envoltorios estables y aquí
   * abajo se rellenan con las versiones frescas de cada render.
   */
  const handlersRef = useRef<{
    tap: (x: number, y: number) => void;
    hover: (x: number, y: number) => void;
  }>({ tap: () => undefined, hover: () => undefined });

  const gestures = useMapGestures({
    minScale,
    maxScale,
    onFrame: draw,
    onTap: (x, y) => handlersRef.current.tap(x, y),
    onDoubleTap: (x, y) => {
      if (!(vistaPrevia && onAbrir)) gestures.zoomBy(2.2, x, y, true);
    },
    onHover: (x, y) => handlersRef.current.hover(x, y),
    onHoverEnd: () => setFocusedIndex(-1),
    onScaleChange: setViewScale,
    onPanningChange: setPanning,
    soloToque: vistaPrevia,
  });
  gesturesRef.current = gestures;

  const handleHover = useCallback(
    (clientX: number, clientY: number) => {
      const world = gestures.toWorld(clientX, clientY);
      if (!world) return;
      const view = gestures.viewRef.current;
      const seatPx = seatPitch * view.scale * 0.86;
      if (seatPx < MIN_SEAT_PX) return;
      const radius = Math.max(seatPx / 2, 6) / view.scale;
      const idx = findNearestSeat(grid, seats, world.x, world.y, radius);
      setFocusedIndex((prev) => (prev === idx ? prev : idx));
      gestures.requestFrame();
    },
    [grid, seats, seatPitch, gestures]
  );

  const selectSection = useCallback(
    (id: string | 'ALL') => {
      setSectionFilter(id);
      if (id === 'ALL') {
        autoFitRef.current = true;
        gestures.fitRect(encuadre(), fitPadding(), true);
        return;
      }
      autoFitRef.current = false;
      const sec = map.sections.find((s) => s.id === id);
      if (!sec) return;
      const rect = sectionBounds(sec, 28);
      // Encuadra la zona sin pasar del tamaño cómodo de butaca: una zona chica
      // ya no se convierte en una pared de círculos gigantes.
      const el = gestures.containerRef.current;
      const comfy = SECTION_FIT_SEAT_PX / (seatPitch * 0.86);
      if (el && rect.width > 0 && rect.height > 0) {
        const fitScale = Math.min(
          (el.clientWidth - 56) / rect.width,
          (el.clientHeight - 56) / rect.height
        );
        if (fitScale > comfy) {
          gestures.centerOn(rect.minX + rect.width / 2, rect.minY + rect.height / 2, comfy, true);
          return;
        }
      }
      gestures.fitRect(rect, 28, true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitBounds, map.sections, gestures, seatPitch]
  );

  useEffect(() => {
    if (!ready || !acercarA?.length) return;
    const puntos = acercarA.flatMap((id) => {
      const i = indexById.get(id);
      return i == null ? [] : [seats[i]];
    });
    if (!puntos.length) return;
    autoFitRef.current = false;
    gestures.centerOn(
      puntos.reduce((s, p) => s + p.x, 0) / puntos.length,
      puntos.reduce((s, p) => s + p.y, 0) / puntos.length,
      acercarSeatPx / (seatPitch * 0.86),
      true
    );
    // Solo cuando cambia la propuesta: después, el plano lo mueve quien compra.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acercarA, ready]);

  const tryToggle = useCallback(
    (index: number) => {
      const seat = seats[index];
      const status = statusAt(index);
      if (selectedSet.has(seat.id)) {
        onToggle(seat.id);
        setStatusMessage(`Quitaste ${seat.label}${seat.row ? ` de la fila ${seat.row}` : ''}.`);
        return;
      }
      if (status === 'unknown') {
        setStatusMessage('Todavía estamos confirmando esa butaca. Espera un momento e inténtalo.');
        return;
      }
      if (status !== 'available') {
        setStatusMessage(
          status === 'held'
            ? 'Esa butaca está apartada por otro comprador ahora mismo. Elige otra.'
            : 'Esa butaca ya no está disponible. Elige otra.'
        );
        return;
      }
      if (selected.length >= maxSelect) {
        setStatusMessage(`Máximo ${maxSelect} butacas por compra. Quita alguna para elegir otra.`);
        return;
      }
      onToggle(seat.id);
      setStatusMessage(
        `${seat.row ? `Fila ${seat.row}, ` : ''}butaca ${seat.label}, ${seat.sectionName}, ${formatPrice(seat.shownPrice)}${currency && currency !== 'MXN' ? ` ${currency}` : ''}. Agregada.`
      );
    },
    [seats, statusAt, selectedSet, selected.length, maxSelect, onToggle, currency]
  );

  const handleTap = useCallback(
    (clientX: number, clientY: number) => {
      // En el mini plano acercar una zona no llevaba a ningún lado: tocar es «Elegir lugares».
      if (vistaPrevia && onAbrir) {
        onAbrir();
        return;
      }
      const world = gestures.toWorld(clientX, clientY);
      if (!world) return;
      const view = gestures.viewRef.current;
      const seatPx = seatPitch * view.scale * 0.86;

      // Zona de pie (sin butacas): a cualquier zoom, tocarla es elegirla para comprar por cantidad.
      const ga = onPickGaZone
        ? sectionShapes.find((s) => s.seatCount === 0 && pointInPolygon(world.x, world.y, s.points))
        : undefined;
      if (ga && onPickGaZone) {
        onPickGaZone({ slug: ga.slug, name: ga.name });
        setStatusMessage(`Zona ${ga.name}: de pie, sin butaca numerada. Elige cuántos boletos.`);
        return;
      }

      if (seatPx >= selectSeatPx) {
        // Radio de toque mayor que el radio dibujado: el objetivo real son
        // 24×24 px aunque la butaca se pinte más pequeña.
        const radius =
          Math.max(seatPx / 2, conDedoGrande ? DEDO.radio : TOUCH_RADIUS_PX) / view.scale;
        const idx = findNearestSeat(grid, seats, world.x, world.y, radius, (i) => !dimmedAt(i));
        if (idx >= 0) {
          setFocusedIndex(idx);
          tryToggle(idx);
          gestures.requestFrame();
        }
        // Con zoom suficiente, tocar el hueco entre butacas no hace nada: un
        // reencuadre aquí alejaría el mapa justo cuando el usuario está
        // eligiendo, que es la peor sorpresa posible.
        return;
      }

      // Demasiado alejado para un objetivo táctil honesto (24×24 px): el toque
      // NAVEGA en vez de seleccionar. Para elegir sin acercarse está la lista.
      // Con bandas por fila, la zona tocada es la de la butaca que quede bajo el dedo.
      const banda = sectionShapes.find((s) => s.bandas)?.bandas?.ancho;
      const bajo = banda ? findNearestSeat(grid, seats, world.x, world.y, banda / 2) : -1;
      const hit =
        bajo >= 0
          ? sectionShapes.find((s) => s.id === seats[bajo]!.sectionId)
          : sectionShapes.find((s) => pointInPolygon(world.x, world.y, s.points));
      if (hit && sectionFilter === hit.id) {
        // La zona ya está encuadrada y sus butacas aún son chicas para tocarlas: el segundo toque acerca
        // justo ahí. Antes volvía a encuadrar la zona y nunca se llegaba a poder elegir.
        gestures.centerOn(world.x, world.y, acercarSeatPx / (seatPitch * 0.86), true);
        setStatusMessage(`Zona ${hit.name}. Toca una butaca para elegirla.`);
      } else if (hit && window.matchMedia('(pointer: coarse)').matches) {
        // En el teléfono, el primer toque en una zona ya acerca justo donde se tocó, al tamaño en que las butacas
        // se pueden elegir: elegir asiento pasa de tres toques a dos (auditoría de procesos, 20-12-2026).
        autoFitRef.current = false;
        setSectionFilter(hit.id);
        gestures.centerOn(world.x, world.y, acercarSeatPx / (seatPitch * 0.86), true);
        setStatusMessage(`Zona ${hit.name}. Toca una butaca para elegirla.`);
      } else if (hit) {
        selectSection(hit.id);
        setStatusMessage(`Zona ${hit.name}. Acércate para elegir butaca, o usa la lista de abajo.`);
      } else {
        gestures.zoomBy(1.8, clientX, clientY, true);
      }
    },
    [
      grid,
      seats,
      seatPitch,
      dimmedAt,
      tryToggle,
      sectionShapes,
      selectSection,
      gestures,
      onPickGaZone,
      selectSeatPx,
      acercarSeatPx,
      conDedoGrande,
      sectionFilter,
      vistaPrevia,
      onAbrir,
    ]
  );

  handlersRef.current = { tap: handleTap, hover: handleHover };

  // Tamaño real del viewport (flex suele reportar 0 en el primer paint).
  useEffect(() => {
    const el = gestures.containerRef.current;
    if (!el) return;
    const apply = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (!width || !height) return;
      const dpr = resolveDpr();
      sizeRef.current = { width, height, dpr };
      if (sectionCanvasRef.current) {
        sectionCtxRef.current = prepareCanvas(sectionCanvasRef.current, sizeRef.current);
      }
      if (seatCanvasRef.current) {
        seatCtxRef.current = prepareCanvas(seatCanvasRef.current, sizeRef.current);
      }
      sectionSigRef.current = '';
      if (!ready || autoFitRef.current) {
        gestures.fitRect(encuadre(), fitPadding(), false);
        if (!ready) setReady(true);
      }
      gestures.requestFrame();
    };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    const stopAutoFit = () => {
      autoFitRef.current = false;
    };
    el.addEventListener('pointerdown', stopAutoFit);
    el.addEventListener('wheel', stopAutoFit, { passive: true });
    return () => {
      ro?.disconnect();
      el.removeEventListener('pointerdown', stopAutoFit);
      el.removeEventListener('wheel', stopAutoFit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBounds, ready]);

  // Cualquier cambio de datos o filtros pide un frame; el rAF hace el resto.
  useEffect(() => {
    gestures.requestFrame();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    feed.version,
    sectionPaints,
    focusedIndex,
    selectedSet,
    accessibleOnly,
    heatMode,
    priceCap,
    colorMode,
  ]);

  // Butaca perdida en un 409: se centra, late y se anuncia.
  useEffect(() => {
    if (!conflictIndexes.length) return;
    conflictUntilRef.current = performance.now() + CONFLICT_PULSE_MS;
    const seat = seats[conflictIndexes[0]];
    gestures.centerOn(
      seat.x,
      seat.y,
      Math.max(gestures.viewRef.current.scale, maxScale * 0.75),
      true
    );
    setFocusedIndex(conflictIndexes[0]);
    setStatusMessage(
      `Otro comprador apartó ${seat.row ? `la fila ${seat.row}, ` : ''}butaca ${seat.label}. La marcamos en el mapa: elige otra.`
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflictIndexes, seats, maxScale]);

  // ---------------------------------------------------------------------------
  // Teclado sobre el mapa (paneo/zoom). La SELECCIÓN con teclado vive en el
  // selector accesible: un canvas no puede exponer 45.000 objetivos de foco.
  // ---------------------------------------------------------------------------
  const onMapKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (vistaPrevia && onAbrir) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAbrir();
        }
        return;
      }
      const step = e.shiftKey ? 120 : 48;
      const view = gestures.viewRef.current;
      switch (e.key) {
        case 'ArrowLeft':
          view.tx += step;
          break;
        case 'ArrowRight':
          view.tx -= step;
          break;
        case 'ArrowUp':
          view.ty += step;
          break;
        case 'ArrowDown':
          view.ty -= step;
          break;
        case '+':
        case '=':
          gestures.zoomBy(1.25, undefined, undefined, true);
          return;
        case '-':
        case '_':
          gestures.zoomBy(1 / 1.25, undefined, undefined, true);
          return;
        case '0':
          autoFitRef.current = true;
          gestures.fitRect(encuadre(), fitPadding(), true);
          return;
        default:
          return;
      }
      e.preventDefault();
      gestures.requestFrame();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitBounds]
  );

  const focusOnSeatIndex = useCallback(
    (index: number) => {
      setFocusedIndex(index);
      const seat = seats[index];
      if (!seat) return;
      const targetScale = Math.max(
        gestures.viewRef.current.scale,
        acercarSeatPx / (seatPitch * 0.86)
      );
      gestures.centerOn(seat.x, seat.y, Math.min(targetScale, maxScale), true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seats, seatPitch, maxScale, selectSeatPx, acercarSeatPx]
  );

  // ---------------------------------------------------------------------------
  // Selección → resumen
  // ---------------------------------------------------------------------------
  const selectedInfo: SelectedSeatInfo[] = useMemo(() => {
    return selected
      .map((id) => {
        const idx = indexById.get(id);
        if (idx == null) return null;
        const seat = seats[idx];
        return {
          seatId: id,
          label: seat.label,
          sectionName: seat.sectionName,
          sectionSlug: sectionMeta.get(seat.sectionId)?.slug ?? '',
          price: seat.price,
          shownPrice: seat.shownPrice,
          offerId: seat.offerId,
        };
      })
      .filter((x) => x !== null);
  }, [selected, indexById, seats, sectionMeta]);

  const selectionTotalValue = selectedInfo.reduce((s, x) => s + (x.shownPrice ?? x.price), 0);
  const focused = focusedIndex >= 0 ? seats[focusedIndex] : null;
  const focusedStatus = focusedIndex >= 0 ? statusAt(focusedIndex) : null;

  const totalTickets = feed.aggregates?.totalTickets ?? 0;
  const loadPercent =
    totalTickets > 0 ? Math.min(100, Math.round((feed.loadedTickets / totalTickets) * 100)) : 0;

  // Sin butacas numeradas el plano son sus zonas, con un cuadrito por lugar.
  const soloZonas = seats.length === 0;
  if (soloZonas && !sectionShapes.length) {
    return <p className={styles.empty}>Mapa no disponible para este evento.</p>;
  }

  // Selector por lista (teclado y lector de pantalla). En la compra pública va
  // plegado bajo «Elegir por lista»; sigue completo y operable.
  const accessiblePicker = soloZonas ? null : (
    <AccessibleSeatPicker
      seats={seats}
      sectionOrder={visibleSections.map((s) => ({ id: s.id, name: s.name }))}
      seatIndexesBySection={seatIndexesBySection}
      statusAt={statusAt}
      selectedIds={selected}
      maxSelect={maxSelect}
      currency={currency}
      accessibleOnly={accessibleOnly}
      onAccessibleOnlyChange={setAccessibleOnly}
      onToggleSeat={onToggle}
      onFocusSeat={focusOnSeatIndex}
      loading={feed.loadingDetail}
    />
  );

  return (
    <div
      className={styles.wrap}
      data-compact={compact || undefined}
      data-preview={vistaPrevia || undefined}
    >
      {feed.error && (
        <p className={styles.connError} role="alert">
          {feed.error}
        </p>
      )}

      {pendiente && !feed.error ? (
        <p className={styles.srOnly} role="status">
          Cargando disponibilidad…
        </p>
      ) : null}

      {feed.loadingDetail && !vistaPrevia && !(grande && pendiente) && (
        <div className={styles.loadBar} data-carga="">
          <div className={styles.loadTrack} aria-hidden>
            <span style={{ width: `${loadPercent}%` }} />
          </div>
          <p role="status" aria-live="polite">
            {/* Corto y sin cifras técnicas (revisión r12: «0 %… ya puedes elegir en las zonas cargadas» se
                contradecía). Solo invita a elegir cuando ya hay zonas listas. */}
            {loadPercent > 0
              ? 'Cargando lugares. Ya puedes elegir en las zonas con color.'
              : 'Cargando lugares…'}
          </p>
        </div>
      )}

      {!compact ? (
        <div className={styles.toolbar}>
          <ul className={styles.legend} aria-label="Leyenda de estados">
            <li>
              <LegendMark kind="available" zoneColors={[...tones.values()]} />
              Libre (color de su zona) <em>{derived.counts.available}</em>
            </li>
            <li>
              <LegendMark kind="sold" />
              Ocupada <em>{derived.counts.sold + derived.counts.held}</em>
            </li>
            <li>
              <LegendMark kind="selected" />
              Tuya <em>{selected.length}</em>
            </li>
            <li>
              <LegendMark kind="accessible" />
              Accesible <em>{derived.counts.accessibleFree}</em>
            </li>
          </ul>
          <div className={styles.zoomBtns}>
            <span className={feed.live ? styles.liveOn : styles.liveOff} role="status">
              {feed.live ? 'En vivo' : 'Actualizando cada 12 s'}
            </span>
            <button
              type="button"
              className={accessibleOnly ? styles.toggleOn : undefined}
              onClick={() => setAccessibleOnly((v) => !v)}
              aria-pressed={accessibleOnly}
              title="Mostrar solo lugares accesibles"
            >
              ♿ Accesibles
            </button>
            <button
              type="button"
              className={heatMode === 'price' ? styles.toggleOn : undefined}
              onClick={() => setHeatMode((v) => (v === 'price' ? 'off' : 'price'))}
              aria-pressed={heatMode === 'price'}
            >
              Precio
            </button>
            <button
              type="button"
              className={heatMode === 'view' ? styles.toggleOn : undefined}
              onClick={() => setHeatMode((v) => (v === 'view' ? 'off' : 'view'))}
              aria-pressed={heatMode === 'view'}
              disabled={seats.length > SIGHTLINE_MAX_SEATS}
              title={
                seats.length > SIGHTLINE_MAX_SEATS
                  ? 'La calidad de vista no está disponible en recintos de más de 12,000 butacas'
                  : 'Calidad de vista'
              }
            >
              Vista
            </button>
            <button
              type="button"
              className={showEgress ? styles.toggleOn : undefined}
              onClick={() => setShowEgress((v) => !v)}
              aria-pressed={showEgress}
              aria-controls="egress-legend egress-status"
              title="Rutas de salida por sección"
              disabled={
                !projected.aisles.length && !projected.exits.length && !projected.stairs.length
              }
            >
              Salidas
            </button>
            <button
              type="button"
              onClick={() => gestures.zoomBy(1.25, undefined, undefined, true)}
              aria-label="Acercar"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => gestures.zoomBy(1 / 1.25, undefined, undefined, true)}
              aria-label="Alejar"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => {
                autoFitRef.current = true;
                gestures.fitRect(encuadre(), fitPadding(), true);
              }}
              aria-label="Ajustar al recinto"
            >
              Encajar
            </button>
          </div>
        </div>
      ) : null}

      {heatMode === 'price' && priceRange.max > priceRange.min && (
        <div className={styles.heatBar}>
          <div className={styles.heatScale} aria-hidden />
          <div className={styles.heatLabels}>
            <span>${formatNumber(priceRange.min, 0)}</span>
            <span>Mapa de precios</span>
            <span>${formatNumber(priceRange.max, 0)}</span>
          </div>
          <label className={styles.priceFilter}>
            Máx. ${formatNumber((priceCap ?? priceRange.max) || 0, 0)}
            <input
              type="range"
              min={priceRange.min}
              max={priceRange.max}
              step={Math.max(1, Math.round((priceRange.max - priceRange.min) / 20))}
              value={priceCap ?? priceRange.max}
              onChange={(e) => setPriceCap(Number(e.target.value))}
            />
          </label>
        </div>
      )}

      {heatMode === 'view' && (
        <div className={styles.heatBar}>
          <div className={styles.viewHeatScale} aria-hidden />
          <div className={styles.heatLabels}>
            <span>Restringida</span>
            <span>Calidad de vista</span>
            <span>Premium</span>
          </div>
        </div>
      )}

      {showEgress && (
        <ul id="egress-legend" className={styles.egressLegend} aria-label="Leyenda de salidas">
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
            Ruta activa
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchBottleneck}`} aria-hidden />
            Cuello de botella
          </li>
        </ul>
      )}

      {showEgress && egressOverlay && (
        <p id="egress-status" className={styles.egressHint} role="status" aria-live="polite">
          {egressOverlay.hasNetwork
            ? `Rutas de salida · ${egressOverlay.paths.length} sección(es)${
                egressOverlay.clearanceMinutes != null
                  ? ` · vaciado ~${egressOverlay.clearanceMinutes.toFixed(1)} min`
                  : ''
              }`
            : 'Sin red de pasillos/salidas para calcular rutas'}
        </p>
      )}

      {levels.length > 0 && !vistaPrevia && (
        <div className={styles.sections} data-scroll-x role="toolbar" aria-label="Niveles">
          <button
            type="button"
            className={levelFilter === 'ALL' ? styles.secActive : styles.sec}
            aria-label="Todos los niveles"
            onClick={() => {
              setLevelFilter('ALL');
              selectSection('ALL');
            }}
          >
            {grande ? 'Todos' : 'Todos los niveles'}
          </button>
          {levels.map((lv) => (
            <button
              key={lv.id}
              type="button"
              className={levelFilter === lv.id ? styles.secActive : styles.sec}
              onClick={() => {
                setLevelFilter(lv.id);
                setSectionFilter('ALL');
              }}
            >
              {grande ? nombreDeNivel(lv.name, seccionesDe.get(lv.id) ?? []) : lv.name}
            </button>
          ))}
        </div>
      )}

      {!compact && visibleSections.length > 0 && (
        <div className={styles.sections} data-scroll-x role="toolbar" aria-label="Secciones">
          <button
            type="button"
            className={sectionFilter === 'ALL' ? styles.secActive : styles.sec}
            onClick={() => selectSection('ALL')}
          >
            Todo el venue
          </button>
          {visibleSections.map((sec) => {
            const price = shownPriceOf(sec.id);
            const stat = derived.bySection.get(sec.id);
            return (
              <button
                key={sec.id}
                type="button"
                className={sectionFilter === sec.id ? styles.secActive : styles.sec}
                onClick={() => selectSection(sec.id)}
              >
                <i style={{ background: '#3A3A3E' }} />
                {sec.name}
                {stat && <em>{stat.free} libres</em>}
                {price > 0 && <em>{formatPrice(price)}</em>}
              </button>
            );
          })}
        </div>
      )}

      {clave}

      {compact && !vistaPrevia ? (
        <div className={styles.floatAnchor}>
          <div className={styles.floatStack} role="toolbar" aria-label="Controles del mapa">
            <button
              type="button"
              onClick={() => gestures.zoomBy(1.25, undefined, undefined, true)}
              aria-label="Acercar"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => gestures.zoomBy(1 / 1.25, undefined, undefined, true)}
              aria-label="Alejar"
            >
              −
            </button>
            {controls}
            <div className={styles.toolsWrap}>
              <button
                type="button"
                aria-label="Más herramientas del mapa"
                aria-expanded={toolsOpen}
                aria-haspopup="menu"
                onClick={() => setToolsOpen((v) => !v)}
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <circle cx="5" cy="12" r="1.6" />
                  <circle cx="12" cy="12" r="1.6" />
                  <circle cx="19" cy="12" r="1.6" />
                </svg>
              </button>
              {toolsOpen ? (
                <div className={styles.toolsMenu} role="menu">
                  {/* Teléfono: se acerca con dos dedos; aquí queda la forma de hacerlo con uno. */}
                  <button
                    type="button"
                    role="menuitem"
                    data-solo-tel=""
                    onClick={() => gestures.zoomBy(1.5, undefined, undefined, true)}
                  >
                    Acercar
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-solo-tel=""
                    onClick={() => gestures.zoomBy(1 / 1.5, undefined, undefined, true)}
                  >
                    Alejar
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={heatMode === 'view'}
                    disabled={soloZonas || seats.length > SIGHTLINE_MAX_SEATS}
                    onClick={() => {
                      setHeatMode((v) => (v === 'view' ? 'off' : 'view'));
                      setToolsOpen(false);
                    }}
                  >
                    Calidad de vista
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={showEgress}
                    aria-controls="egress-legend egress-status"
                    disabled={
                      !projected.aisles.length &&
                      !projected.exits.length &&
                      !projected.stairs.length
                    }
                    onClick={() => {
                      setShowEgress((v) => !v);
                      setToolsOpen(false);
                    }}
                  >
                    Salidas
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      autoFitRef.current = true;
                      gestures.fitRect(encuadre(), fitPadding(), true);
                      setToolsOpen(false);
                    }}
                  >
                    Ver todo el recinto
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {conMini ? (
        <div className={styles.miniAncla}>
          <button
            ref={miniRef}
            type="button"
            className={styles.mini}
            aria-label="Ver todo el recinto"
            onClick={() => {
              autoFitRef.current = true;
              gestures.fitRect(encuadre(), fitPadding(), true);
            }}
          >
            <span className={styles.miniRotulo}>{stageName}</span>
            <svg
              viewBox={`${fitBounds.minX} ${fitBounds.minY} ${fitBounds.width} ${fitBounds.height}`}
              aria-hidden="true"
            >
              {sectionPaints.map((p) => (
                <polygon
                  key={p.shape.id}
                  points={p.shape.points.map((q) => q.join(',')).join(' ')}
                  fill={p.fill}
                />
              ))}
              <rect
                className={styles.miniEscenario}
                x={stage.x}
                y={stage.y}
                width={stage.width}
                height={stageDepth}
              />
              <rect ref={miniVistaRef} className={styles.miniVista} />
            </svg>
            <span className={styles.miniTodo}>Ver todo</span>
          </button>
        </div>
      ) : null}

      <div
        ref={gestures.containerRef}
        className={`${styles.viewport} ${panning ? styles.dragging : ''} ${vistaPrevia && onAbrir ? styles.previa : ''}`}
        // El mapa es una superficie de manipulación directa: el navegador no
        // debe robar el gesto. La caja mide ≤58vh a propósito, para que quede
        // página alrededor por la que hacer scroll con el dedo.
        style={
          {
            // El mini plano solo se toca: el dedo sigue desplazando la página.
            touchAction: vistaPrevia ? 'pan-y pinch-zoom' : 'none',
            // Proporción del plano: en el teléfono la caja toma su alto y no deja medio marco vacío.
            '--map-ratio': (fitBounds.height / Math.max(1, fitBounds.width)).toFixed(3),
          } as CSSProperties
        }
        tabIndex={0}
        // `application` porque las flechas aquí significan «desplazar el
        // mapa», no «leer la siguiente línea». La compra completa está
        // disponible sin este control, en el selector accesible de abajo.
        role={vistaPrevia && onAbrir ? 'button' : 'application'}
        aria-label={
          vistaPrevia && onAbrir
            ? 'Escenario y plano del recinto: elegir lugares'
            : soloZonas
              ? 'Mapa gráfico del recinto. Flechas para desplazar, más y menos para acercar, 0 para ver todo. Con teclado o lector de pantalla, elige en la lista de zonas.'
              : 'Mapa gráfico del recinto. Flechas para desplazar, más y menos para acercar, 0 para ver todo. Para elegir butaca con teclado o lector de pantalla, usa «Elegir butaca por lista», más abajo.'
        }
        onKeyDown={onMapKeyDown}
      >
        {/* Capa estructural inferior — pocos nodos, se queda en SVG. */}
        <svg
          className={styles.svg}
          aria-hidden
          focusable="false"
          style={{ opacity: ready ? 1 : 0 }}
        >
          <defs>
            <linearGradient id="stageGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#141414" />
              <stop offset="100%" stopColor="#2A2622" />
            </linearGradient>
            <linearGradient id="fieldGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#14261B" />
              <stop offset="100%" stopColor="#0F1D15" />
            </linearGradient>
            <linearGradient id="dirtGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4A3220" />
              <stop offset="100%" stopColor="#2E1E13" />
            </linearGradient>
          </defs>
          <g ref={svgBaseGroupRef}>
            {stageIsField ? (
              <g>
                <rect
                  x={stage.x}
                  y={stage.y}
                  width={stage.width}
                  height={stageDepth}
                  rx={10}
                  fill={stageIsDirt ? 'url(#dirtGrad)' : 'url(#fieldGrad)'}
                  stroke="rgba(255,255,255,0.18)"
                  strokeWidth={2}
                />
                {stageIsDirt ? null : (
                  <>
                    <line
                      x1={stage.x + stage.width / 2}
                      y1={stage.y + 6}
                      x2={stage.x + stage.width / 2}
                      y2={stage.y + stageDepth - 6}
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth={2}
                    />
                    <circle
                      cx={stage.x + stage.width / 2}
                      cy={stage.y + stageDepth / 2}
                      r={Math.min(stage.width, stageDepth) * 0.14}
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth={2}
                    />
                  </>
                )}
              </g>
            ) : (
              <g>
                <rect
                  x={stage.x}
                  y={stage.y}
                  width={stage.width}
                  height={stageDepth}
                  rx={6}
                  fill="url(#stageGrad)"
                  stroke="rgba(166,138,107,0.55)"
                  strokeWidth={1.5}
                />
                {/* Borde frontal del escenario: la línea dorada mira al público. */}
                <rect
                  x={stage.x + 4}
                  y={stage.y + stageDepth - 4}
                  width={stage.width - 8}
                  height={3}
                  rx={1.5}
                  fill="#A68A6B"
                />
              </g>
            )}
            {/* Un solo rótulo, dentro de la forma. */}
            <text
              x={stage.x + stage.width / 2}
              y={stage.y + stageDepth / 2}
              textAnchor="middle"
              dominantBaseline="central"
              style={{ fontFamily: 'var(--tv-f-u, Roboto), system-ui, sans-serif' }}
              fontWeight={600}
              // En unidades del plano y proporcional al escenario: con un tamaño fijo, en una arena grande el rótulo
              // quedaba de dos pixeles y se leía como una raya.
              fontSize={Math.max(11, Math.min(stageDepth * 0.42, stage.width / 8.5))}
              letterSpacing={Math.max(1, stage.width / 90)}
              fill={stageIsField ? 'rgba(255,255,255,0.55)' : '#C9B59A'}
            >
              {stageName.toUpperCase()}
            </text>
            {projected.aisles.map((aisle) =>
              levelFilter !== 'ALL' && aisle.levelId && aisle.levelId !== levelFilter ? null : (
                <polyline
                  key={aisle.id}
                  points={aisle.points.map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke="rgba(148,163,184,0.35)"
                  strokeWidth={10}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )
            )}
            {projected.obstacles.map((obs) =>
              levelFilter !== 'ALL' && obs.levelId && obs.levelId !== levelFilter ? null : (
                <polygon
                  key={obs.id}
                  points={obs.points.map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="rgba(63,63,70,0.55)"
                  stroke="rgba(161,161,170,0.5)"
                  strokeWidth={1}
                />
              )
            )}
            {projected.stairs.map((stair) =>
              levelFilter !== 'ALL' &&
              stair.fromLevelId &&
              stair.toLevelId &&
              stair.fromLevelId !== levelFilter &&
              stair.toLevelId !== levelFilter ? null : (
                <polyline
                  key={stair.id}
                  points={stair.points.map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke="rgba(251,146,60,0.7)"
                  strokeWidth={12}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="8 5"
                />
              )
            )}
            {projected.furniture.map((item) => {
              if (levelFilter !== 'ALL' && item.levelId && item.levelId !== levelFilter)
                return null;
              if (item.type === 'led') {
                return (
                  <g key={item.id} transform={`translate(${item.x} ${item.y})`}>
                    <rect
                      x={-26}
                      y={-8}
                      width={52}
                      height={16}
                      rx={2}
                      fill="#1a0510"
                      stroke="#be123c"
                      strokeWidth={1}
                    />
                    <rect
                      x={-22}
                      y={-5}
                      width={44}
                      height={10}
                      rx={1}
                      fill="#be123c"
                      opacity={0.55}
                    />
                  </g>
                );
              }
              if (item.type === 'speaker') {
                return (
                  <g key={item.id} transform={`translate(${item.x} ${item.y})`}>
                    <rect
                      x={-7}
                      y={-10}
                      width={14}
                      height={20}
                      rx={2}
                      fill="#0f0f12"
                      stroke="#404040"
                      strokeWidth={1}
                    />
                    <circle cx={0} cy={-4} r={3.4} fill="#27272a" />
                    <circle cx={0} cy={5} r={2.4} fill="#27272a" />
                  </g>
                );
              }
              if (item.type === 'door') {
                return (
                  <g key={item.id} transform={`translate(${item.x} ${item.y})`}>
                    <rect
                      x={-10}
                      y={-4}
                      width={20}
                      height={8}
                      rx={1}
                      fill="rgba(34,197,94,0.35)"
                      stroke="#22c55e"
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
          </g>
        </svg>

        {/* Capa de secciones: sólo se repinta con la transformación o los filtros. */}
        <canvas ref={sectionCanvasRef} className={styles.canvas} aria-hidden />
        {/* Capa de butacas: es la única que repinta cada delta del SSE. */}
        <canvas ref={seatCanvasRef} className={styles.canvas} aria-hidden />
        {pendiente && !feed.error && derived.conocidas === 0 ? (
          <div className={styles.espera} aria-hidden="true">
            <span>Cargando disponibilidad…</span>
          </div>
        ) : null}

        {/* Overlays estructurales por encima de las butacas. */}
        <svg
          className={styles.svg}
          aria-hidden
          focusable="false"
          style={{ opacity: ready ? 1 : 0 }}
        >
          <g ref={svgOverlayGroupRef}>
            {projected.exits.map((ex) => {
              if (levelFilter !== 'ALL' && ex.levelId && ex.levelId !== levelFilter) return null;
              if (!ex.points.length) return null;
              const [x, y] = ex.points[0];
              const r = Math.max((ex.width ?? 32) * 0.28, 7);
              return (
                <g key={ex.id} opacity={0.95}>
                  {ex.points.length >= 2 ? (
                    <polyline
                      points={ex.points.map(([px, py]) => `${px},${py}`).join(' ')}
                      fill="none"
                      stroke="rgba(34,197,94,0.55)"
                      strokeWidth={ex.width ?? 28}
                      strokeLinecap="round"
                    />
                  ) : null}
                  <circle
                    cx={x}
                    cy={y}
                    r={r}
                    fill="rgba(34,197,94,0.85)"
                    stroke="#14532d"
                    strokeWidth={1.5}
                  />
                  <text
                    x={x}
                    y={y - r - 4}
                    textAnchor="middle"
                    fontSize={9}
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
                    stroke={active ? '#f472b6' : 'rgba(244,114,182,0.35)'}
                    strokeWidth={active ? 5 : 2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={active ? '10 6' : '6 5'}
                    opacity={active ? 0.95 : 0.55}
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
                />
              ))}
            {(map.venue?.focusPoints ?? []).map((f) => {
              if (levelFilter !== 'ALL' && f.levelId && f.levelId !== levelFilter) return null;
              return (
                <g key={f.id}>
                  <circle
                    cx={f.x}
                    cy={f.y}
                    r={6}
                    fill="rgba(250,250,250,0.92)"
                    stroke="#A68A6B"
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
          </g>
        </svg>
      </div>

      {/* Detalle de la butaca bajo el cursor: informativo, NO región viva.
          Quien navega con lector de pantalla llega a la butaca por el selector
          accesible, cuya opción ya lleva el detalle completo en su nombre; una
          región viva aquí haría que todo se dijera dos veces. */}
      <p className={compact && !focused ? styles.srOnly : styles.focus}>
        {focused
          ? `${focused.row ? `Fila ${focused.row}, ` : ''}butaca ${focused.label}, ${focused.sectionName}, ${formatPrice(focused.shownPrice)}${currency && currency !== 'MXN' ? ` ${currency}` : ''}${focused.accessible ? ', lugar accesible' : ''}${
              focusedStatus === 'available'
                ? ', disponible'
                : focusedStatus === 'held'
                  ? ', apartada'
                  : focusedStatus === 'selected'
                    ? ', seleccionada'
                    : focusedStatus === 'unknown'
                      ? ', cargando'
                      : ', no disponible'
            }`
          : ''}
      </p>

      {/* Única región viva del mapa: el RESULTADO de la última acción
          («agregada», «la apartó otro comprador», «máximo alcanzado»). Es lo
          que el foco por sí solo no cuenta. */}
      <p className={styles.actionMessage} role="status" aria-live="polite">
        {statusMessage}
      </p>

      {!compact ? (
        <aside className={styles.tray} aria-label="Selección">
          <div className={styles.trayHead}>
            <div>
              <p className={styles.trayTitle}>
                {selectedInfo.length
                  ? `${selectedInfo.length} asiento${selectedInfo.length === 1 ? '' : 's'}`
                  : 'Ninguno seleccionado'}
              </p>
              <p className={styles.traySub}>
                {selectedInfo.length
                  ? `Total ${formatPrice(selectionTotalValue)}${currency && currency !== 'MXN' ? ` ${currency}` : ''}`
                  : `Máx. ${maxSelect}`}
              </p>
            </div>
            {selectedInfo.length > 0 && onClear && (
              <button type="button" className={styles.trayClear} onClick={onClear}>
                Limpiar
              </button>
            )}
          </div>
          {selectedInfo.length > 0 && (
            <ul className={styles.trayList}>
              {selectedInfo.map((item) => (
                <li key={item.seatId}>
                  <div>
                    <strong>{item.label}</strong>
                    <span>
                      {item.sectionName} · {formatPrice(item.shownPrice ?? item.price)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Quitar ${item.label}`}
                    onClick={() => onToggle(item.seatId)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      ) : null}

      {compact ? (
        vistaPrevia || soloZonas ? null : (
          <details
            className={styles.listPicker}
            ref={listaRef}
            open={listaAbierta}
            onToggle={(e) => setListaAbierta(e.currentTarget.open)}
          >
            <summary>Elegir por lista</summary>
            {accessiblePicker}
          </details>
        )
      ) : (
        accessiblePicker
      )}
    </div>
  );
}

/**
 * Marca de leyenda: forma + color. El estado no puede comunicarse sólo por
 * color (WCAG 1.4.1), así que la leyenda enseña exactamente la silueta que
 * dibuja el canvas.
 */
/** Butaca ocupada (regla de Adam, 14-12-2026: lo ocupado en gris, lo libre con el color de su zona). */
const TAKEN_GRAY = '#3F3F45';
/** Libre en el modo «Ocupación»: el champaña de la marca. */
const CHAMPANA_LIBRE = '#F3E2BF';
/**
 * Cuánto fondo se mezcla en una zona apagada de la vista de la tienda (0 = color pleno, 1 = fondo). Con 0.74 quedaba
 * tan oscura como una butaca ocupada; con 0.42 sigue teniendo el color de su zona, claramente por debajo de una libre.
 */
const DIM_ZONA = 0.3;

function LegendMark({
  kind,
  zoneColors,
}: {
  kind: 'available' | 'held' | 'sold' | 'selected' | 'accessible';
  zoneColors?: string[];
}) {
  const common = { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': true } as const;
  if (kind === 'accessible') {
    return (
      <svg {...common} className={styles.legendMark}>
        <circle cx={7} cy={7} r={5} fill="#17171A" stroke="#8EAFD0" strokeWidth={1.5} />
      </svg>
    );
  }
  const fill =
    kind === 'available'
      ? (zoneColors?.[0] ?? '#8EAFD0')
      : kind === 'held' || kind === 'sold'
        ? TAKEN_GRAY
        : '#FFFFFF';
  return (
    <svg {...common} className={styles.legendMark}>
      <rect x={1.5} y={2.5} width={11} height={9} rx={1.5} fill={fill} />
      {kind === 'held' && (
        <path
          d="M3.5 10.5 L10.5 3.5"
          stroke="rgba(9,9,11,0.8)"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      )}

      {kind === 'selected' && (
        <rect
          x={0.5}
          y={1.5}
          width={13}
          height={11}
          rx={2}
          fill="none"
          stroke="#fff"
          strokeWidth={1.2}
        />
      )}
    </svg>
  );
}

/** Derive checkout offerId from majority zone among selected seats */
export function primaryOfferIdFromSelection(items: SelectedSeatInfo[], fallback = ''): string {
  if (!items.length) return fallback;
  const counts = new Map<string, number>();
  for (const i of items) {
    if (!i.offerId) continue;
    counts.set(i.offerId, (counts.get(i.offerId) ?? 0) + 1);
  }
  let best = fallback;
  let n = 0;
  for (const [id, c] of counts) {
    if (c > n) {
      best = id;
      n = c;
    }
  }
  return best || items[0]?.offerId || fallback;
}

export function selectionTotal(items: SelectedSeatInfo[]): number {
  return items.reduce((s, i) => s + i.price, 0);
}
