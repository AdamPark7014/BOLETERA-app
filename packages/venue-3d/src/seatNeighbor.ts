/**
 * El asiento de al lado, para «Asiento anterior / siguiente» de la vista «Desde tu asiento».
 *
 * Una persona que mira el escenario desde su butaca quiere comparar con la de al lado SI SE PUEDE COMPRAR: se salta lo vendido,
 * apartado o bloqueado y se queda con el siguiente asiento libre de la misma fila (y de la misma sección y nivel). Si ya no hay
 * más en esa dirección devuelve `null`: la app apaga el botón en vez de mandar a un asiento que no existe.
 *
 * Es matemática pura (sin three ni React) para probarla con `node --test` y usarla igual en la web, Android e iPhone (el visor
 * de las apps lleva este módulo empaquetado con `pnpm visor3d:movil`). La regla es una sola; las apps no la recalculan.
 */

/** Lo mínimo que se necesita de un asiento (lo cumple `Seat3D` del visor y lo que arma la app). */
export interface SeatNeighborInput {
  id: string;
  /** Texto del asiento («12», «A12»): de aquí sale el número con el que se ordena la fila. */
  label: string;
  /** Fila. Sin fila no hay vecinos: cada asiento está solo. */
  row?: string;
  /** Sección a la que pertenece (nombre o id: solo importa que sea la misma para los asientos de una misma sección). */
  section?: string;
  levelId?: string;
  /** Posición en el plano: desempata cuando el texto no trae número. */
  x: number;
  y: number;
  /** `available` es el único que se puede comprar; todo lo demás se salta. */
  status?: string;
}

/** Número con el que se sienta el asiento en su fila: el último entero del texto («A12» → 12, «12» → 12), o `null` si no hay. */
export function seatNumber(label: string): number | null {
  const m = /(\d+)\D*$/.exec(label ?? '');
  return m ? Number(m[1]) : null;
}

function rowKey(s: SeatNeighborInput): string {
  return `${s.levelId ?? ''}|${s.section ?? ''}|${s.row ?? ''}`;
}

/** ¿El asiento `a` se sienta antes que el `b` en su fila? Por número; sin número, por texto «natural»; al final, por posición. */
function antes(a: SeatNeighborInput, b: SeatNeighborInput): number {
  const na = seatNumber(a.label);
  const nb = seatNumber(b.label);
  if (na !== null && nb !== null && na !== nb) return na - nb;
  const t = (a.label ?? '').localeCompare(b.label ?? '', 'es', { numeric: true, sensitivity: 'base' });
  if (t !== 0) return t;
  return a.x - b.x || a.y - b.y;
}

/**
 * El id del asiento libre más cercano a `actual` en su fila, hacia `paso` (< 0 anterior, > 0 siguiente). `null` si ya no hay
 * (la orilla de la fila, o lo que queda de ese lado está ocupado) o si el asiento actual no existe / no tiene fila.
 *
 * `permitidos`: ids que cuentan como libres aunque el servidor los marque apartados (los que la persona ya tiene en su
 * carrito: están apartados POR ELLA, y compararlos con el de al lado es justo lo que busca).
 */
export function findAvailableNeighbor(
  seats: readonly SeatNeighborInput[],
  actual: string,
  paso: number,
  permitidos: ReadonlySet<string> | readonly string[] = []
): string | null {
  if (!paso) return null;
  const mios = permitidos instanceof Set ? permitidos : new Set<string>(permitidos);
  const yo = seats.find((s) => s.id === actual);
  if (!yo || !yo.row) return null;
  const llave = rowKey(yo);
  const fila = seats.filter((s) => rowKey(s) === llave).sort(antes);
  const i = fila.findIndex((s) => s.id === actual);
  if (i < 0) return null;
  const sentido = paso > 0 ? 1 : -1;
  for (let j = i + sentido; j >= 0 && j < fila.length; j += sentido) {
    const s = fila[j];
    if (s.status === undefined || s.status === 'available' || mios.has(s.id)) return s.id;
  }
  return null;
}
