// Fotos fijas de las categorías y las ciudades (no son de ningún evento, así no se repite la foto de la cartelera).
// Todas de Wikimedia Commons; las CC BY y CC BY-SA deben mostrar su crédito (ajustadas: recortadas y reducidas).

export type FotoFija = {
  /** Sin el `-<ancho>.webp`. */
  base: string;
  anchos: [number, number];
  ancho: number;
  alto: number;
  autor: string;
  licencia: string;
  /** Posición del recorte (`object-position`). */
  posicion?: string;
};

const foto = (
  archivo: string,
  anchos: [number, number],
  alto: number,
  autor: string,
  licencia: string,
  posicion?: string
): FotoFija => ({
  base: `/tienda/grande/${archivo}`,
  anchos,
  ancho: anchos[1],
  alto,
  autor,
  licencia,
  posicion,
});

export const FOTO_CATEGORIA: Record<string, FotoFija> = {
  MUSIC: foto('conciertos', [640, 1280], 853, 'Tyler Savitski', 'CC BY-SA 4.0'),
  THEATER: foto('teatro', [640, 1280], 743, 'Hundnase', 'CC BY-SA 4.0'),
  SPORTS: foto('deportes', [640, 1280], 960, '掬茶', 'CC BY-SA 3.0'),
  COMEDY: foto('comedia', [640, 1280], 720, 'Matt Botsford', 'CC0', '70% 20%'),
  STANDUP: foto('comedia', [640, 1280], 720, 'Matt Botsford', 'CC0', '70% 20%'),
  FAMILY: foto('familia', [640, 1280], 851, 'Wander-earth', 'CC BY-SA 4.0'),
  FESTIVAL: foto('festival', [640, 1280], 720, 'Jakub Jacobsky', 'CC0'),
  CONFERENCE: foto('escena', [640, 1280], 853, 'Kane Reinholdtsen', 'CC0'),
};

export const FOTO_CIUDAD: Record<string, FotoFija> = {
  'ciudad de mexico': foto('cdmx', [640, 1280], 920, 'Diego Delso', 'CC BY-SA 3.0'),
  cdmx: foto('cdmx', [640, 1280], 920, 'Diego Delso', 'CC BY-SA 3.0'),
  guadalajara: foto('guadalajara', [640, 1280], 1081, 'Alejan98', 'CC0'),
  monterrey: foto('monterrey', [640, 1280], 960, 'ProtoplasmaKid', 'CC BY-SA 4.0'),
  puebla: foto('puebla', [640, 1280], 919, 'Diego Delso', 'CC BY-SA 3.0'),
  queretaro: foto('queretaro', [640, 1280], 853, 'icastaneda', 'CC BY-SA 4.0'),
  leon: foto('leon', [640, 1280], 853, 'Wikimedia Commons', 'CC BY-SA 4.0'),
  cancun: foto('cancun', [480, 960], 539, 'dronepicr', 'CC BY 2.0'),
  merida: foto('merida', [480, 960], 827, 'Sharon Hahn Darlin', 'CC BY 2.0'),
  oaxaca: foto('oaxaca', [480, 960], 643, 'Xaltotum', 'CC BY-SA 3.0'),
  tijuana: foto('tijuana', [480, 960], 1280, 'Ncysea', 'CC BY-SA 4.0', '50% 35%'),
};

export const claveCiudad = (nombre: string) =>
  nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const creditoFoto = (f: FotoFija) => `Foto: ${f.autor} · ${f.licencia} (ajustada)`;
