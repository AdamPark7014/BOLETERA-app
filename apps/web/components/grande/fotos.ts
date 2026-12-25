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
  /** Página del original. */
  url: string;
};

/** Página de cada original en Wikimedia Commons (la licencia pide enlazarlo). */
const ORIGEN: Record<string, string> = {
  conciertos:
    'https://commons.wikimedia.org/wiki/File:Ross_Thompson_of_One_Step_Closer_playing_at_The_Roxy_in_Lakewood,_OH.jpg',
  teatro: 'https://commons.wikimedia.org/wiki/File:Tbilisi_Opera_House_-_Main_Hall_from_Stage.jpg',
  deportes: 'https://commons.wikimedia.org/wiki/File:Chiba_Marine_Stadium_at_Night_20101104.JPG',
  comedia: 'https://commons.wikimedia.org/wiki/File:LATE_NIGHT_(Unsplash).jpg',
  familia: 'https://commons.wikimedia.org/wiki/File:Puppet_show_inside_HawaMahal_Jaipur.jpg',
  festival: 'https://commons.wikimedia.org/wiki/File:Light_Festival_(Unsplash).jpg',
  escena: 'https://commons.wikimedia.org/wiki/File:Microphone_on_a_karaoke_night_(Unsplash).jpg',
  cdmx: 'https://commons.wikimedia.org/wiki/File:Palacio_de_Bellas_Artes,_M%C3%A9xico_D.F.,_M%C3%A9xico,_2014-10-13,_DD_37.JPG',
  guadalajara:
    'https://commons.wikimedia.org/wiki/File:Catedral_de_Guadalajara_en_la_noche_08-09-2022.jpg',
  monterrey: 'https://commons.wikimedia.org/wiki/File:Macroplaza_Monterrey_2022_-_3.jpg',
  puebla:
    'https://commons.wikimedia.org/wiki/File:Catedral_de_Puebla,_M%C3%A9xico,_2013-10-11,_DD_13.JPG',
  queretaro:
    'https://commons.wikimedia.org/wiki/File:Acueducto_de_Quer%C3%A9taro_en_Calzada_de_los_Arcos.jpg',
  leon: 'https://commons.wikimedia.org/wiki/File:Arco_de_la_Calzada,_Le%C3%B3n,_Guanajuato_-_6.jpg',
  cancun:
    'https://commons.wikimedia.org/wiki/File:Cancun_beach_aerial_-_Luftbild_(18632395003).jpg',
  merida:
    'https://commons.wikimedia.org/wiki/File:Catedral_de_M%C3%A9rida_-_San_Ildefonso,_Merida,_Yucatan,_Mexico_-_Marzo_2021_con_Policia_Turistica.jpg',
  oaxaca:
    'https://commons.wikimedia.org/wiki/File:Iglesia_de_Santo_Domingo_Oaxaca_de_Juarez,_Oax._M%C3%A9xico.JPG',
  tijuana: 'https://commons.wikimedia.org/wiki/File:Tijuana_Arch_2019.jpg',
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
  url: ORIGEN[archivo]!,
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
  monterrey: foto('monterrey', [640, 1280], 960, 'ProtoplasmaKid', 'CC BY-SA 4.0', '50% 4%'),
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
