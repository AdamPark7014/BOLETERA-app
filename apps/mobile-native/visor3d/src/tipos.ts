/*
 * Visor 3D de la app (Black Ticket): tipos del puente entre la app nativa (Kotlin / Swift) y la página.
 *
 * La app habla con la página por `window.btVisor` (comandos) y la página le contesta con eventos JSON
 * (`window.BtNativo.evento(texto)` en Android, `webkit.messageHandlers.btNativo` en iOS). Todo el vocabulario
 * va en español y es el MISMO en las dos plataformas: ver INTEGRAR.md.
 */

export type Tema = 'noche' | 'marfil';
export type Calidad = 'alta' | 'media' | 'baja';
export type Modo = 'orbit' | 'seat';
/** Capa de color del recinto: «off» = el color de cada zona; «price» = por precio; «view» = calidad de vista. */
export type Capa = 'off' | 'price' | 'view' | 'occupancy';
export type Paleta = 'oro' | 'categorias';

/** Una zona a la venta (la oferta del API: `offers[]` de `discovery/events/:slug`). */
export interface ZonaPrecio {
  /** Id de la oferta. */
  id: string;
  /** `zone` de la oferta: se une con el `slug` de la sección del mapa. */
  zona: string;
  nombre?: string;
  /** Precio base en pesos (el mismo que enseña el plano 2D). */
  precio: number;
  /** Lugares que quedan: pinta de gente la pista general según lo vendido. */
  disponibles?: number;
  /** Color forzado (#RRGGBB). Sin color, el visor reparte la paleta por precio. */
  color?: string;
}

export interface DatosVisor {
  /** `seatMap.snapshotData` del evento (objeto o su JSON). */
  seatMap: unknown;
  /** Respuesta de `GET 3d/events/:eventId/interactive` (o solo `{ statusBySeat }`). */
  interactive?: unknown;
  tema?: Tema;
  zonasPrecio?: ZonaPrecio[];
  /** Ids de asiento ya elegidos. */
  seleccion?: string[];
  moneda?: string;
  calidad?: Calidad;
  modo?: Modo;
  /** Con `modo: 'seat'`: desde qué asiento se mira. */
  asientoId?: string;
  paleta?: Paleta;
  capa?: Capa;
  /** Zona a resaltar al abrir (id de oferta, de sección o `zone`). */
  zonaResaltada?: string | null;
}

export type EventoVisor =
  | { tipo: 'puente'; version: string }
  | { tipo: 'listo'; asientos: number; zonas: number; calidad: Calidad; ms: number }
  | { tipo: 'zonaTocada'; id: string; nombre: string; origen: 'pista' }
  | {
      tipo: 'asientoTocado';
      id: string;
      etiqueta: string;
      fila: string;
      zonaId: string;
      zona: string;
      precio: number | null;
      seleccionado: boolean;
    }
  | { tipo: 'modo'; modo: Modo; asientoId: string | null }
  /**
   * En «Desde tu asiento»: los asientos LIBRES de al lado en la misma fila (el anterior y el siguiente; `null` = ya no hay de ese
   * lado). Sale con cada cambio de asiento, así la app enciende o apaga «Asiento anterior / siguiente» sin preguntar.
   */
  | { tipo: 'vecinos'; asientoId: string; anterior: string | null; siguiente: string | null }
  | { tipo: 'calidad'; calidad: Calidad; motivo: 'automatica' | 'app' }
  | { tipo: 'error'; codigo: string; mensaje: string }
  | { tipo: 'sinWebGL'; motivo: string }
  /** Un renglón de lo que midió el diagnóstico (contexto, tamaño del lienzo, dibujos, píxeles…). Ver `diagnostico.ts`. */
  | { tipo: 'diagnostico'; texto: string }
  /** El lienzo tiene píxeles con luz por primera vez: ya se ve algo (a diferencia de `listo`, que solo dice que hay lienzo). */
  | { tipo: 'primerCuadro'; ms: number; detalle: string };

export const VERSION_PUENTE = '1.1.0';
