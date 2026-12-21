// Casos de prueba del Inicio, solo para desarrollo (la página responde 404 en producción). Sirven para ver los
// estados que la cartelera real de la demo no da: arte con foco y crédito, un evento, cincuenta, título larguísimo,
// agotado, sin precio, vacío y error. Las imágenes de `/_casos/` son locales y no van al repositorio.
import type { EntradaInicio } from '@/lib/inicio/datos';
import type {
  ArchivosArte,
  ArteLite,
  EventoInicio,
  Faceta,
  NombreVariante,
  OfertaInicio,
  PlanMembresia,
} from '@/lib/inicio/tipos';

const DIA = 86_400_000;

function archivo(name: string, width: number, height: number, focal?: { x: number; y: number }) {
  const a: ArchivosArte = {
    name,
    width,
    height,
    focal,
    jpg: `/_casos/${name}.jpg`,
    webp: `/_casos/${name}.webp`,
    avif: `/_casos/${name}.avif`,
    widths: [480, 960],
  };
  return { ratio: '', mode: 'recorte' as const, clean: a };
}

function arte(
  id: string,
  hue: number,
  v: Partial<Record<NombreVariante, ReturnType<typeof archivo>>>,
  credit = ''
): ArteLite {
  return { version: 1, id, eventHue: hue, credit, variants: v };
}

const ARTE_BOAVENTURA = arte(
  'boav',
  212,
  {
    web: archivo('boav-web', 1920, 1080, { x: 0.54, y: 0.31 }),
    phone: archivo('boav-phone', 1170, 2535, { x: 0.5, y: 0.2 }),
    card: archivo('boav-card', 1080, 1350, { x: 0.5, y: 0.3 }),
    icon: archivo('boav-icon', 768, 768, { x: 0.5, y: 0.35 }),
    banner: archivo('boav-banner', 2400, 1000, { x: 0.54, y: 0.31 }),
  },
  'Foto: Naty Tôrres · CC BY 2.0'
);

const ARTE_COMEDIA = arte('comedia', 352, {
  web: archivo('comedia-web', 1100, 688, { x: 0.8, y: 0.3 }),
  phone: archivo('comedia-phone', 720, 900, { x: 0.5, y: 0.3 }),
  card: archivo('comedia-card', 720, 900, { x: 0.5, y: 0.3 }),
  icon: archivo('comedia-icon', 512, 512, { x: 0.5, y: 0.3 }),
});

const ARTE_JAZZ = arte('jazz', 24, {
  web: archivo('jazz-web', 1100, 688, { x: 0.8, y: 0.45 }),
  phone: archivo('jazz-phone', 720, 900, { x: 0.5, y: 0.45 }),
  card: archivo('jazz-card', 720, 900, { x: 0.5, y: 0.45 }),
  icon: archivo('jazz-icon', 512, 512, { x: 0.5, y: 0.4 }),
});

const ARTE_BALLET = arte('ballet', 38, {
  web: archivo('ballet-web', 1100, 688, { x: 0.5, y: 0.4 }),
  card: archivo('ballet-card', 720, 900, { x: 0.5, y: 0.4 }),
  icon: archivo('ballet-icon', 512, 512, { x: 0.5, y: 0.4 }),
});

const oferta = (
  name: string,
  allInPrice: number,
  remainingQuantity: number | null
): OfertaInicio => ({
  name,
  allInPrice,
  remainingQuantity,
  isAvailable: remainingQuantity !== 0,
});

const ZONAS = [
  oferta('Luneta', 3090, 4),
  oferta('Platea baja', 1674, 39),
  oferta('Platea alta', 1116, 71),
  oferta('Balcón', 669.6, 89),
];

function ev(
  ahora: Date,
  n: number,
  dias: number,
  titulo: string,
  extra: Partial<EventoInicio> = {}
): EventoInicio {
  return {
    id: `caso-${n}`,
    slug: `caso-${n}`,
    title: titulo,
    startsAt: new Date(ahora.getTime() + dias * DIA).toISOString(),
    category: 'MUSIC',
    genre: null,
    minPriceAllIn: 669.6,
    currency: 'MXN',
    venue: { name: 'Auditorio Metropolitano', city: 'Puebla' },
    offers: ZONAS,
    ...extra,
  };
}

const FACETAS: Faceta = {
  cities: [
    { name: 'Puebla', count: 6 },
    { name: 'Monterrey', count: 3 },
    { name: 'Ciudad de México', count: 4 },
  ],
  categories: [
    { key: 'MUSIC', count: 8 },
    { key: 'SPORTS', count: 2 },
    { key: 'THEATER', count: 2 },
    { key: 'COMEDY', count: 2 },
    { key: 'FESTIVAL', count: 1 },
  ],
};

const PLANES: PlanMembresia[] = [
  {
    name: 'Black',
    tier: 'Black',
    price: 199,
    billingPeriod: 'MONTHLY',
    description:
      'Entra antes que todos: la fase Socios abre antes de la venta general. También abonos de temporada.',
  },
];

function arteSet(ahora: Date): EventoInicio[] {
  return [
    ev(ahora, 1, 6.5, 'Daniel Boaventura · En Casa Tour', {
      genre: 'Pop',
      artwork: ARTE_BOAVENTURA,
      offers: [
        oferta('Luneta', 3090, 4),
        oferta('Platea baja', 1674, 39),
        oferta('Platea alta', 1116, 71),
        oferta('Balcón', 669.6, 89),
      ],
    }),
    ev(ahora, 2, 4.5, 'Comedia Abierta · Stand-up', {
      category: 'COMEDY',
      genre: 'Stand-up',
      artwork: ARTE_COMEDIA,
      minPriceAllIn: 390.6,
      venue: { name: 'Teatro de la Ciudad', city: 'Puebla' },
    }),
    ev(ahora, 3, 5.5, 'Noche de Jazz · Atardecer en vivo', {
      genre: 'Jazz',
      artwork: ARTE_JAZZ,
      minPriceAllIn: 502.2,
      venue: { name: 'Foro Angelópolis', city: 'Puebla' },
    }),
    ev(ahora, 4, 7.2, 'Gala de Ballet', {
      category: 'THEATER',
      genre: 'Ballet',
      artwork: ARTE_BALLET,
      minPriceAllIn: 558,
    }),
    ev(ahora, 5, 12, 'Cascanueces', { category: 'THEATER', artwork: ARTE_BALLET }),
    ev(ahora, 6, 14, 'Clásico Regio', {
      category: 'SPORTS',
      venue: { name: 'Arena Monterrey', city: 'Monterrey' },
      image: '/demo/portadas/arena-monterrey.jpg',
    }),
    ev(ahora, 7, 21, 'Electro Night', {
      image: '/demo/portadas/electro-night.jpg',
      venue: { name: 'Arena Ciudad de México', city: 'Ciudad de México' },
    }),
    ev(ahora, 8, 33, 'Open Air Fest', {
      category: 'FESTIVAL',
      image: '/demo/portadas/open-air-fest.jpg',
      venue: { name: 'Foro Solar', city: 'Puebla' },
    }),
  ];
}

export const CASOS = [
  'arte',
  'uno',
  'cincuenta',
  'largo',
  'agotado',
  'sinprecio',
  'sinfoto',
  'vacio',
  'ciudad',
  'error',
  'busqueda',
  'sinresultados',
] as const;
export type Caso = (typeof CASOS)[number];

export function construirCaso(caso: Caso, ahora: Date): EntradaInicio {
  const base: EntradaInicio = {
    eventos: arteSet(ahora),
    facetas: FACETAS,
    planes: PLANES,
    ciudad: null,
    consulta: null,
    ahora,
  };
  switch (caso) {
    case 'uno':
      return { ...base, eventos: [arteSet(ahora)[0]!], planes: [], facetas: null };
    case 'cincuenta':
      return {
        ...base,
        eventos: Array.from({ length: 50 }, (_, i) =>
          ev(ahora, 100 + i, i * 0.9 + 0.4, `Evento de la lista número ${i + 1}`, {
            category: ['MUSIC', 'COMEDY', 'THEATER', 'SPORTS', 'FESTIVAL'][i % 5],
            image: '/demo/portadas/arena-cdmx.jpg',
            venue: {
              name: `Recinto ${(i % 7) + 1}`,
              city: ['Puebla', 'Monterrey', 'Ciudad de México'][i % 3]!,
            },
          })
        ),
      };
    case 'largo': {
      const lista = arteSet(ahora);
      lista[0] = {
        ...lista[0]!,
        title:
          'Gran Festival Internacional de Música, Danza y Artes Escénicas — Noche de Gala Benéfica por la Cultura y la Educación 2027',
      };
      lista[1] = {
        ...lista[1]!,
        title: 'Supercalifragilisticoespialidosoextraordinariamente Largo',
        venue: {
          name: 'Auditorio Nacional de las Artes Escénicas y la Música Contemporánea',
          city: 'Ciudad de México',
        },
      };
      return { ...base, eventos: lista };
    }
    case 'agotado':
      return {
        ...base,
        eventos: arteSet(ahora).map((e, i) =>
          i % 2 === 0
            ? {
                ...e,
                offers: ZONAS.map((o) => ({ ...o, remainingQuantity: 0, isAvailable: false })),
              }
            : e
        ),
      };
    case 'sinprecio':
      return {
        ...base,
        eventos: arteSet(ahora).map((e) => ({ ...e, minPriceAllIn: null, minPrice: null })),
      };
    case 'sinfoto':
      return {
        ...base,
        eventos: arteSet(ahora).map((e) => ({
          ...e,
          artwork: null,
          image: null,
          bannerImage: null,
        })),
      };
    case 'vacio':
      return { ...base, eventos: [], planes: [] };
    case 'ciudad':
      return { ...base, eventos: [], ciudad: 'Monterrey' };
    case 'error':
      return { ...base, eventos: null };
    case 'busqueda':
      return { ...base, consulta: 'jazz', busqueda: arteSet(ahora).slice(0, 3) };
    case 'sinresultados':
      return { ...base, consulta: 'zzz', busqueda: [] };
    default:
      return base;
  }
}
