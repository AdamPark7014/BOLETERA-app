/**
 * «Mejor lugar disponible» con punto focal.
 *
 * Antes se tomaban los primeros boletos en orden alfabético (sección, fila, número), así que «mejor lugar» era
 * en realidad «el primero de la lista». Aquí cada butaca recibe un puntaje de vista (0–1) y se elige el bloque
 * de N butacas seguidas en la misma fila con el mejor puntaje, castigando el bloque que deja una butaca suelta
 * entre él y una ocupada (nadie la compra después). Es lo que hacen Ticketmaster (Top Picks) y seats.io.
 *
 * Funciones puras: sin Prisma ni Redis, para probarlas con datos a mano.
 */

export type BestSeatCandidate = {
  ticketId: string;
  seatId: string;
  section: string | null;
  row: string | null;
  seatNumber: string | null;
  /** Posición en planta, en las mismas unidades que el escenario. */
  x: number | null;
  y: number | null;
  /** Calidad de vista guardada (0–1 o 0–100). Manda sobre la distancia si existe. */
  viewQuality: number | null;
  /** true = libre para apartar; false = vendida, apartada o bloqueada (cuenta para los huecos). */
  available: boolean;
};

export type StageFocus = { x: number; y: number; width?: number; depth?: number };

export type BestSeatPick<T extends BestSeatCandidate> = {
  seats: T[];
  score: number;
  contiguous: boolean;
};

const ORPHAN_PENALTY = 0.12;

export function seatNumberOf(value: string | null | undefined): number {
  const n = parseInt(String(value ?? '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

/** Centro del frente del escenario: ahí mira el público. */
export function stageFocalPoint(
  stage: StageFocus | null | undefined
): { x: number; y: number } | null {
  if (!stage || !Number.isFinite(stage.x) || !Number.isFinite(stage.y)) return null;
  return { x: stage.x + (stage.width ?? 0) / 2, y: stage.y + (stage.depth ?? 0) / 2 };
}

/**
 * Puntaje 0–1 de cada butaca. Con `viewQuality` se usa ese valor; si no, la cercanía al punto focal dentro de la
 * oferta (70 %: la más cercana 1, el doble de lejos 0.5) y qué tan de frente queda (30 %). Sin escenario ni calidad, todas valen lo mismo y decide el orden de la fila.
 */
export function scoreSeats<T extends BestSeatCandidate>(
  seats: T[],
  focal: { x: number; y: number } | null
): Map<string, number> {
  const scores = new Map<string, number>();
  // Cercanía relativa dentro de la oferta: la butaca más cercana vale 1; el doble de lejos, 0.5.
  let minDist = Infinity;
  let maxDist = 0;
  if (focal) {
    for (const s of seats) {
      if (s.x == null || s.y == null) continue;
      const d = Math.hypot(s.x - focal.x, s.y - focal.y);
      minDist = Math.min(minDist, d);
      maxDist = Math.max(maxDist, d);
    }
  }
  for (const s of seats) {
    let score = 0.5;
    if (s.viewQuality != null && Number.isFinite(s.viewQuality)) {
      score = s.viewQuality > 1 ? s.viewQuality / 100 : s.viewQuality;
    } else if (focal && s.x != null && s.y != null && maxDist > 0) {
      const dx = s.x - focal.x;
      const dy = s.y - focal.y;
      const d = Math.hypot(dx, dy);
      const near = d > 0 ? Math.min(1, minDist / d) : 1;
      const frontal = d === 0 ? 1 : Math.abs(dy) / d;
      score = 0.7 * near + 0.3 * frontal;
    }
    scores.set(s.seatId, Math.max(0, Math.min(1, score)));
  }
  return scores;
}

function rowKey(s: BestSeatCandidate) {
  return `${s.section ?? ''}::${s.row ?? ''}`;
}

/**
 * Elige `quantity` butacas. Primero el mejor bloque seguido en una fila; si ninguna fila tiene tantas libres
 * juntas, las mejores sueltas (como antes, pero por puntaje y no por orden alfabético).
 */
export function pickBestSeats<T extends BestSeatCandidate>(
  all: T[],
  quantity: number,
  focal: { x: number; y: number } | null,
  opts: { contiguous?: boolean; jitter?: number } = {}
): BestSeatPick<T> | null {
  const free = all.filter((s) => s.available);
  if (free.length < quantity || quantity < 1) return null;
  const scores = scoreSeats(all, focal);
  // `jitter` (0 por omisión: siempre el mejor): ruido fijo por butaca dentro de esta llamada. Cuando muchos compradores
  // piden lo mismo a la vez y chocan, todos calculan el MISMO mejor bloque; al reintentar con ruido, cada uno prueba uno
  // distinto y no se pisan.
  const noise = new Map<string, number>();
  const jitterOf = (s: T) => {
    if (!opts.jitter) return 0;
    let n = noise.get(s.seatId);
    if (n === undefined) {
      n = Math.random() * opts.jitter;
      noise.set(s.seatId, n);
    }
    return n;
  };
  const scoreOf = (s: T) => (scores.get(s.seatId) ?? 0) + jitterOf(s);

  if (opts.contiguous !== false) {
    const rows = new Map<string, T[]>();
    for (const s of all) {
      const list = rows.get(rowKey(s)) ?? [];
      list.push(s);
      rows.set(rowKey(s), list);
    }

    let best: BestSeatPick<T> | null = null;
    for (const row of rows.values()) {
      const sorted = [...row].sort(
        (a, b) => seatNumberOf(a.seatNumber) - seatNumberOf(b.seatNumber)
      );
      const n = sorted.length;
      for (let i = 0; i + quantity <= n; i++) {
        const slice = sorted.slice(i, i + quantity);
        let ok = true;
        for (let j = 0; j < slice.length; j++) {
          if (!slice[j].available) {
            ok = false;
            break;
          }
          if (
            j > 0 &&
            seatNumberOf(slice[j].seatNumber) !== seatNumberOf(slice[j - 1].seatNumber) + 1
          ) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        let score = slice.reduce((a, s) => a + scoreOf(s), 0) / quantity;
        // Hueco suelto: una sola butaca libre entre el bloque y una ocupada (o la orilla).
        if (leavesOrphan(sorted, i - 1, -1)) score -= ORPHAN_PENALTY;
        if (leavesOrphan(sorted, i + quantity, 1)) score -= ORPHAN_PENALTY;

        if (!best || score > best.score + 1e-9) best = { seats: slice, score, contiguous: true };
      }
    }
    if (best) return best;
  }

  const top = [...free].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, quantity);
  const score = top.reduce((a, s) => a + scoreOf(s), 0) / quantity;
  return { seats: top, score, contiguous: false };
}

/**
 * ¿La butaca en `idx` queda libre pero sola? Lo está si está libre y la siguiente en esa dirección no existe o
 * no está libre (y es consecutiva en número).
 */
function leavesOrphan<T extends BestSeatCandidate>(sorted: T[], idx: number, dir: 1 | -1): boolean {
  const seat = sorted[idx];
  if (!seat || !seat.available) return false;
  const next = sorted[idx + dir];
  if (!next) return true;
  const consecutive = Math.abs(seatNumberOf(next.seatNumber) - seatNumberOf(seat.seatNumber)) === 1;
  return !consecutive || !next.available;
}
