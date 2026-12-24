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
  /** Dibujo realista del recinto (gradería, butacas con forma, público, luz). Apagado por omisión: sin él, todo se ve como antes. */
  realista?: boolean;
  /**
   * Nivel ligero: densidad de píxeles 1, sin efectos, dibujo solo cuando algo cambia y apagado al salir de pantalla. Sin este campo el
   * visor lo decide solo según la GPU (por software o de gama baja → ligero); `false` lo prohíbe, `true` lo fuerza.
   */
  ligero?: boolean;
  /**
   * La pantalla grande del escenario (solo con `realista`). Con `url` va el arte del evento, recortado a la pantalla alrededor de
   * `foco`; con `titulo` se escribe encima; sin arte, el título sobre `color`; sin nada, una pantalla apagada. Si la imagen no
   * se puede leer (CORS, sin red) queda el título sobre el color.
   */
  arte?: ArtePantalla;
  /**
   * Solo con `realista`: categoría del evento (`MUSIC`, `FESTIVAL`, `COMEDY`, `STANDUP`, `SPORTS`…, como la manda la API). Decide quién sale en el
   * escenario: música, el elenco musical; comedia, un micrófono con banco; cualquier otra categoría o sin este campo, el escenario vacío
   * con su luz (un piano en un partido sería información falsa). Campo nuevo y opcional: las apps que no lo mandan ven el escenario vacío.
   */
  categoria?: string;
  /**
   * Solo con `realista`: fracción (0–1) de las butacas LIBRES que se dibujan con público de ejemplo cuando toca sala llena (portada con
   * `publicoModo: 'lleno'` y la vista desde un asiento). Es decoración: siguen libres. Por omisión 0.94; 0 la apaga.
   */
  publicoAmbiente?: number;
  /**
   * Solo estilo realista: a quién se dibuja. `'vendidos'` (POR OMISIÓN, lo seguro al comprar): personas solo en las butacas realmente
   * vendidas. `'lleno'`: portada o ambiente, sala llena. La vista desde un asiento siempre va llena, con el rótulo «Vista de ejemplo».
   */
  publicoModo?: 'lleno' | 'vendidos';
  /** `false`: el visor no pinta «Vista de ejemplo» y lo pinta la app al recibir el evento `vistaEjemplo`. */
  rotuloEjemplo?: boolean;
  /**
   * `false` quita los letreros de nombre de zona (y el del escenario) para una toma limpia de portada. Por omisión `true`, como siempre.
   * Campo nuevo y opcional.
   */
  etiquetasZona?: boolean;
}

/** Lo que muestra la pantalla del escenario. */
export interface ArtePantalla {
  /** https o data: (debe poder leerse desde el visor). */
  url?: string;
  /** Punto del arte que no se debe cortar, 0–1 (x de izquierda a derecha, y de arriba a abajo). Por omisión el centro. */
  foco?: [number, number];
  titulo?: string;
  subtitulo?: string;
  /** Fondo si no hay arte, `#RRGGBB`. */
  color?: string;
}

/** A dónde se manda la cámara (`btVisor.camara`). */
export type DestinoCamara = 'recinto' | 'zona' | 'asiento' | 'vista';

export interface OpcionesCamara {
  /** Duración del vuelo en ms (por omisión 900; 1200 hacia `vista`). Con movimiento reducido siempre salta (0). */
  ms?: number;
  /** Solo `zona`: `oblicua` (por omisión, del lado del escenario) o `cenital`. */
  vista?: 'oblicua' | 'cenital';
  /** Cuánto subir el motivo en el cuadro, 0–0.4 del alto: deja sitio a la hoja de abajo. Por omisión 0. */
  subir?: number;
}

/** Lo que cruza la vista y se quita de la cancha (`btVisor.ocultar`). Lo que no se nombra se muestra. */
export interface OcultarVisor {
  /** El poste que sube del marcador central. */
  mastil?: boolean;
  /** El marcador central completo (y su poste). */
  marcador?: boolean;
  /** El aro del lado más cercano a la cámara. */
  aroCercano?: boolean;
}

/** Qué hace tocar el recinto (`btVisor.alTocar`): `asiento` elige la butaca (como siempre); `zona` avisa la zona y no elige nada. */
export type ToqueVisor = 'asiento' | 'zona';

/**
 * Fondo, luz, materiales y efectos de la escena (`btVisor.escena`). Todo opcional; lo que no se dice queda como en `base`
 * (`noche` por omisión: la escena de siempre). Los colores son `#RRGGBB`; un valor inválido se ignora.
 */
export interface TemaEscena {
  base?: 'noche' | 'papel';
  fondo?: string;
  /** `null` quita la niebla. */
  niebla?: { color: string; cerca: number; lejos: number } | null;
  luz?: {
    ambiente?: number;
    ambienteAsiento?: number;
    sol?: { color?: string; intensidad?: number; sombra?: boolean };
    relleno?: { color?: string; intensidad?: number };
    hemisferio?: {
      cielo?: string;
      suelo?: string;
      sueloAsiento?: string;
      intensidad?: number;
      intensidadAsiento?: number;
    };
    /** Los focos cálidos colgados sobre las gradas. */
    focosDeSala?: boolean;
  };
  materiales?: {
    /** `null` quita el piso del edificio. */
    piso?: string | null;
    /** `null` quita el muro con paneles y la cinta LED. */
    muro?: string | null;
    techo?: boolean;
    ocupado?: string;
    elegido?: string;
    /** Color hacia el que se funden las zonas que no están enfocadas. */
    apagarHacia?: string;
    /** `sobrio` baja cada zona a un tono legible sobre negro (como siempre); `puro` respeta su color tal cual. */
    tonoZonas?: 'sobrio' | 'puro';
  };
  efectos?: { brillo?: boolean; vineta?: boolean; oclusion?: boolean; tonoFilmico?: boolean };
}

export type EventoVisor =
  | { tipo: 'puente'; version: string }
  | { tipo: 'listo'; asientos: number; zonas: number; calidad: Calidad; ms: number }
  /**
   * Tocaron una zona. `origen: 'pista'` = el piso de una pista de pie (como siempre). `origen: 'zona'` (solo con
   * `btVisor.alTocar('zona')`) = la butaca más cercana al dedo: `id` es el de la oferta de su zona (o de la sección si no hay
   * oferta; sirve tal cual para `enfocarZona` y `camara('zona', id)`), con su `precio` base (`null` si no hay) y los lugares `libres`.
   */
  | {
      tipo: 'zonaTocada';
      id: string;
      nombre: string;
      origen: 'pista' | 'zona';
      precio?: number | null;
      libres?: number;
    }
  /** Una orden de `btVisor.camara`: sale con `fase: 'inicio'` al empezar el vuelo y con `fase: 'llego'` al terminar (también si salta). */
  | { tipo: 'camara'; fase: 'inicio'; destino: DestinoCamara; id: string | null; ms: number }
  /** Desde un asiento hay (`activo`) o ya no hay público de ejemplo en pantalla; `texto` es el rótulo a pintar. */
  | { tipo: 'vistaEjemplo'; activo: boolean; texto: string }
  | {
      tipo: 'camara';
      fase: 'llego';
      destino: DestinoCamara;
      id: string | null;
      ojo: [number, number, number];
      mira: [number, number, number];
      fov: number;
    }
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
  | { tipo: 'primerCuadro'; ms: number; detalle: string; n: number };

export const VERSION_PUENTE = '1.2.0';
