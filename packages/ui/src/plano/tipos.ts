/** Lo que entrega `GET /hold-map/events/:eventId` (apps/api/src/modules/hold-map). */
export type AccesoPlano = 'manage' | 'box' | 'read';
export type TipoApartado = 'online' | 'box' | 'admin' | 'other';

export type ApartadoPlano = {
  id: string;
  seatId: string | null;
  quantity: number;
  channel: string;
  kind: TipoApartado;
  who: string | null;
  mine: boolean;
  createdAt: string;
  expiresAt: string;
  paying: boolean;
  canRelease: boolean;
};

export type BloqueoPlano = {
  id: string;
  seatId: string | null;
  category: string;
  label: string | null;
  reason: string | null;
  by: string | null;
  createdAt: string;
};

export type DatosPlano = {
  eventId: string;
  now: string;
  access: AccesoPlano;
  holdSeconds: number | null;
  offers: Array<{ id: string; name: string; zone: string; price: number }>;
  seats: { free: string[]; sold: string[]; held: string[]; blocked: string[] };
  holds: ApartadoPlano[];
  blocks: BloqueoPlano[];
};

/** Geometría ya proyectada: cada app la arma con `@boletera/venue-engine` desde `/inventory/:eventId/map`. */
export type GeometriaPlano = {
  secciones: Array<{ id: string; nombre: string; zona?: string }>;
  butacas: Array<{
    id: string;
    seccionId: string;
    fila: string;
    numero: string;
    x: number;
    y: number;
  }>;
  escenario?: { x: number; y: number; width?: number; depth?: number } | null;
};

export type MotivoPlano = { reason: string; category: string };

/** Lo que la app sabe hacer. Lo que no viene, no se ofrece. Cada acción responde con la frase de éxito. */
export type AccionesPlano = {
  /** Todo o nada, y siempre con motivo. */
  soltar: (
    apartados: { holdIds: string[]; seatIds: string[] },
    motivo: MotivoPlano
  ) => Promise<string>;
  apartar?: (seatIds: string[], minutos: number, motivo: MotivoPlano) => Promise<string>;
  bloquear?: (seatIds: string[], motivo: MotivoPlano) => Promise<string>;
  desbloquear?: (seatIds: string[], motivo: MotivoPlano) => Promise<string>;
  guardarDuracion?: (minutos: number) => Promise<string>;
};
