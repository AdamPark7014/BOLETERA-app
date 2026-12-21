import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { EventArtService } from './event-art.service';
import { resolveArtFile } from './art-store';
import type { ArtVisionResult } from './art-vision';
import type { ArtCandidate } from './sources/types';

jest.mock('./safe-fetch', () => {
  const actual = jest.requireActual('./safe-fetch');
  return { ...actual, safeGetImage: jest.fn() };
});
import { safeGetImage } from './safe-fetch';

const startsAt = new Date('2027-02-28T03:00:00Z');

/** Borra la carpeta temporal; en Windows sharp puede tardar en soltar un archivo y no debe tumbar la prueba. */
function cleanup(path: string) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // carpeta temporal del sistema: se limpia sola
  }
}

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cmevent0001abcdefghij',
    title: 'Daniel Boaventura · En Casa Tour (función de prueba)',
    startsAt,
    timezone: 'America/Mexico_City',
    category: 'MUSIC',
    image: null,
    metadata: {},
    artwork: null,
    venue: { name: 'Auditorio Metropolitano', city: 'Puebla', timezone: 'America/Mexico_City' },
    artists: [{ role: 'HEADLINER', artist: { name: 'Daniel Boaventura' } }],
    ...overrides,
  };
}

async function photo(w = 1200, h = 1600) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#14161f"/>
    <rect x="${w * 0.3}" y="${h * 0.3}" width="${w * 0.4}" height="${h * 0.7}" fill="#2a2f45"/>
    <ellipse cx="${w * 0.5}" cy="${h * 0.2}" rx="${w * 0.1}" ry="${h * 0.08}" fill="#d9a183"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

const vision: ArtVisionResult = {
  analysis: {
    subject: 'persona',
    people: 1,
    hasText: false,
    textBox: null,
    freeZone: 'left',
    icon: 'mic',
    eventKind: 'concierto',
    usable: true,
    by: 'ia',
  },
  focal: {
    x: 0.5,
    y: 0.2,
    face: { x: 0.4, y: 0.12, w: 0.2, h: 0.16 },
    subject: { x: 0.3, y: 0.1, w: 0.4, h: 0.9 },
    by: 'ia',
  },
};

function setup(event: ReturnType<typeof makeEvent>) {
  const updates: Array<Record<string, unknown>> = [];
  const prisma = {
    event: {
      findFirst: jest.fn(async () => event),
      findUnique: jest.fn(async () => ({ metadata: event.metadata })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        updates.push(data);
        Object.assign(event, data);
        return event;
      }),
    },
  };
  const visionService = { analyze: jest.fn(async () => vision) };
  const service = new EventArtService(prisma as never, visionService as never);
  const find = jest.fn();
  (service as unknown as { search: { find: jest.Mock } }).search = { find };
  return { service, prisma, updates, visionService, find };
}

const candidate = (over: Partial<ArtCandidate> = {}): ArtCandidate => ({
  id: 'commons-abc',
  source: 'commons',
  sourceLabel: 'Foto de Wikimedia Commons',
  matchedName: 'Daniel Boaventura',
  verdict: 'exacta',
  ambiguous: false,
  imageUrl: 'https://upload.wikimedia.org/x.jpg',
  width: 1920,
  height: 2880,
  imageKind: 'foto',
  author: 'Naty Tôrres',
  license: 'CC BY 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
  pageUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
  attributionRequired: true,
  credit: 'Foto: Naty Tôrres · CC BY 2.0',
  ...over,
});

describe('EventArtService', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bt-art-'));
    process.env.ART_DIR = dir;
    (safeGetImage as jest.Mock).mockReset();
  });
  afterEach(() => {
    delete process.env.ART_DIR;
    cleanup(dir);
  });

  jest.setTimeout(90000);

  it('con una imagen de internet segura: crédito guardado, 7 formatos, image 3:4 con título y portada limpia', async () => {
    const event = makeEvent();
    const { service, updates, find, visionService } = setup(event);
    find.mockResolvedValue({
      auto: candidate(),
      offered: [candidate({ id: 'deezer-1', source: 'deezer' })],
      notes: [],
    });
    (safeGetImage as jest.Mock).mockResolvedValue({
      buffer: await photo(),
      contentType: 'image/jpeg',
    });

    const r = await service.buildForEvent('org1', event.id);
    expect(r.artwork).not.toBeNull();
    const art = r.artwork!;
    expect(art.source.kind).toBe('commons');
    expect(art.source.credit).toBe('Foto: Naty Tôrres · CC BY 2.0');
    expect(art.source.attributionRequired).toBe(true);
    expect(Object.keys(art.variants).sort()).toEqual([
      'banner',
      'card',
      'icon',
      'phone',
      'poster',
      'tablet',
      'web',
    ]);
    expect(art.variants.poster.titled).toBeDefined();
    expect(art.variants.icon.titled).toBeUndefined();
    for (const v of Object.values(art.variants)) {
      for (const f of [v.clean, v.titled]) {
        if (!f) continue;
        expect(f.focal.x).toBeGreaterThanOrEqual(0);
        expect(f.focal.x).toBeLessThanOrEqual(1);
        expect(f.focal.y).toBeGreaterThanOrEqual(0);
        expect(f.focal.y).toBeLessThanOrEqual(1);
      }
    }
    expect(art.offered?.[0].kind).toBe('deezer');
    expect(visionService.analyze).toHaveBeenCalledTimes(1);

    const data = updates[0] as {
      image: string;
      bannerImage: string;
      metadata: { aiArt: { from: string }; posterAspect: string };
    };
    expect(data.image).toBe(`/media/art/${art.id}/poster-titled.jpg`);
    expect(data.bannerImage).toBe(`/media/art/${art.id}/banner-clean.jpg`);
    expect(data.metadata.aiArt.from).toBe('foto');
    expect(data.metadata.posterAspect).toBe('3/4');
    expect(existsSync(join(dir, art.id, 'source.jpg'))).toBe(true);
    expect(existsSync(join(dir, art.id, 'phone-titled.jpg'))).toBe(true);
  });

  it('un homónimo dudoso no se aplica solo: queda el fondo de la marca y las opciones se ofrecen', async () => {
    const event = makeEvent({ title: 'Carlos Rivera en vivo', artists: [] });
    const { service, find } = setup(event);
    find.mockResolvedValue({
      auto: null,
      offered: [
        candidate({
          id: 'commons-x',
          ambiguous: true,
          verdict: 'alta',
          matchedName: 'Carlos Rivera Homónimo Distinto',
        }),
      ],
      notes: [],
    });
    const r = await service.buildForEvent('org1', event.id);
    expect(r.artwork!.source.kind).toBe('tipografia');
    // El homónimo solo vive en `offered`: ni la fuente ni nada más del arte lleva su nombre.
    expect(r.artwork!.source.matchedName).toBeUndefined();
    const { offered, ...sinOpciones } = r.artwork as unknown as Record<string, unknown>;
    expect(JSON.stringify(sinOpciones)).not.toContain('Homónimo');
    expect(JSON.stringify(offered)).toContain('Homónimo');
    expect(r.artwork!.offered).toHaveLength(1);
    expect(r.artwork!.offered![0].ambiguous).toBe(true);
    expect(safeGetImage).not.toHaveBeenCalled();
  });

  it('un partido («A vs B») no busca foto de ninguno de los dos: escenario con los dos nombres', async () => {
    const event = makeEvent({
      title: 'México vs Estados Unidos · Amistoso',
      category: 'SPORTS',
      artists: [],
    });
    const { service, find } = setup(event);
    const r = await service.buildForEvent('org1', event.id);
    expect(find).not.toHaveBeenCalled();
    expect(safeGetImage).not.toHaveBeenCalled();
    expect(r.artwork!.source.kind).toBe('tipografia');
    // Si el promotor escribe un nombre en «Buscar otra», eso sí se busca.
    find.mockResolvedValue({ auto: null, offered: [], notes: [] });
    await service.searchForEvent('org1', event.id, 'Selección Mexicana');
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('si la descarga falla, el evento igual queda con arte decente', async () => {
    const event = makeEvent();
    const { service, find } = setup(event);
    find.mockResolvedValue({ auto: candidate(), offered: [], notes: [] });
    (safeGetImage as jest.Mock).mockRejectedValue(new Error('timeout'));
    const r = await service.buildForEvent('org1', event.id);
    expect(r.artwork!.source.kind).toBe('tipografia');
    expect(r.notes.join(' ')).toContain('No se pudo usar');
  });

  it('la imagen que puso el promotor por su cuenta no se pisa sola', async () => {
    const event = makeEvent({ image: 'https://cdn.promotor.example/cartel.jpg' });
    const { service, updates, find } = setup(event);
    const r = await service.buildForEvent('org1', event.id);
    expect(r.artwork).toBeNull();
    expect(updates).toHaveLength(0);
    expect(find).not.toHaveBeenCalled();
  });

  it('lo que sube el promotor manda sobre internet, aunque exista otra imagen', async () => {
    const event = makeEvent({ image: 'https://cdn.promotor.example/cartel.jpg' });
    const { service, find, updates } = setup(event);
    const r = await service.buildForEvent('org1', event.id, {
      upload: await photo(900, 1200),
      force: true,
    });
    expect(find).not.toHaveBeenCalled();
    expect(r.artwork!.source.kind).toBe('promotor');
    expect(r.artwork!.source.confidence).toBe('subida');
    expect(updates).toHaveLength(1);
  });

  it('un cartel subido que ya trae fecha y lugar no se vuelve a rotular', async () => {
    const event = makeEvent();
    const { service, visionService } = setup(event);
    visionService.analyze.mockResolvedValue({
      ...vision,
      analysis: {
        ...vision.analysis,
        hasText: true,
        textBox: { x: 0.05, y: 0.7, w: 0.9, h: 0.25 },
      },
    });
    const r = await service.buildForEvent('org1', event.id, { upload: await photo(900, 1200) });
    expect(r.artwork!.variants.poster.titled).toBeUndefined();
    expect(r.artwork!.variants.poster.clean.jpg).toContain('poster-clean');
  });

  it('si el título y los artistas no cambiaron, solo se vuelve a dibujar (sin buscar ni llamar a la IA)', async () => {
    const event = makeEvent();
    const { service, find, visionService } = setup(event);
    find.mockResolvedValue({ auto: candidate(), offered: [], notes: [] });
    (safeGetImage as jest.Mock).mockResolvedValue({
      buffer: await photo(),
      contentType: 'image/jpeg',
    });
    const first = await service.buildForEvent('org1', event.id);
    expect(find).toHaveBeenCalledTimes(1);

    event.startsAt = new Date('2027-03-07T03:00:00Z'); // cambió la fecha
    const second = await service.buildForEvent('org1', event.id);
    expect(find).toHaveBeenCalledTimes(1);
    expect(visionService.analyze).toHaveBeenCalledTimes(1);
    expect(second.artwork!.id).not.toBe(first.artwork!.id);
    expect(second.artwork!.source.credit).toBe(first.artwork!.source.credit);
    expect(second.artwork!.palette).toEqual(first.artwork!.palette);
  });

  it('mover el punto focal rehace los recortes con la misma imagen y marca al promotor como autor', async () => {
    const event = makeEvent();
    const { service, find, visionService } = setup(event);
    find.mockResolvedValue({ auto: candidate(), offered: [], notes: [] });
    (safeGetImage as jest.Mock).mockResolvedValue({
      buffer: await photo(),
      contentType: 'image/jpeg',
    });
    await service.buildForEvent('org1', event.id);
    const r = await service.setFocal('org1', event.id, { x: 0.3, y: 0.4 });
    expect(r.artwork!.focal.by).toBe('promotor');
    expect(r.artwork!.focal.x).toBeCloseTo(0.3, 2);
    expect(r.artwork!.focal.face!.x).toBeLessThan(0.4);
    expect(visionService.analyze).toHaveBeenCalledTimes(1);
  });

  it('«Buscar otra» con un nombre escrito busca ese nombre y deja las opciones para aplicarlas', async () => {
    const event = makeEvent();
    const { service, find } = setup(event);
    find.mockResolvedValue({
      auto: null,
      offered: [candidate({ id: 'deezer-9', source: 'deezer' })],
      notes: [],
    });
    const r = await service.searchForEvent('org1', event.id, '  Boaventura   Daniel ');
    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0][0].name).toBe('Boaventura Daniel');
    expect(r!.views.map((v) => v.id)).toEqual(['deezer-9']);
    (safeGetImage as jest.Mock).mockResolvedValue({
      buffer: await photo(),
      contentType: 'image/jpeg',
    });
    const sinConfirmar = await service.buildForEvent('org1', event.id, {
      candidateId: 'deezer-9',
      force: true,
    });
    expect(sinConfirmar.artwork).toBeNull();
    expect(sinConfirmar.notes.join(' ')).toMatch(/^Falta confirmar el permiso/);

    const applied = await service.buildForEvent('org1', event.id, {
      candidateId: 'deezer-9',
      confirmRights: true,
      force: true,
    });
    expect(applied.artwork!.source.kind).toBe('deezer');
    expect(applied.artwork!.source.permission).toBe('promotor-confirma');
    expect(r!.views[0].permission).toBe('sin-confirmar');
  });

  it('una opción con licencia abierta se aplica con un toque y queda marcada como permiso abierto', async () => {
    const event = makeEvent();
    const { service, find } = setup(event);
    find.mockResolvedValue({
      auto: null,
      eligible: [],
      offered: [candidate({ id: 'commons-7' })],
      notes: [],
    });
    await service.searchForEvent('org1', event.id);
    (safeGetImage as jest.Mock).mockResolvedValue({
      buffer: await photo(),
      contentType: 'image/jpeg',
    });
    const applied = await service.buildForEvent('org1', event.id, {
      candidateId: 'commons-7',
      force: true,
    });
    expect(applied.artwork!.source.permission).toBe('abierta');
  });

  it('con varias fotos de licencia abierta elige la de mejor calidad, y la primera si ninguna gana por margen', async () => {
    const event = makeEvent();
    const { service, find } = setup(event);
    const first = candidate({
      id: 'commons-chica',
      imageUrl: 'https://upload.wikimedia.org/chica.jpg',
    });
    const second = candidate({
      id: 'commons-grande',
      imageUrl: 'https://upload.wikimedia.org/grande.jpg',
    });
    find.mockResolvedValue({
      auto: first,
      eligible: [first, second],
      offered: [second],
      notes: [],
    });
    const chica = await photo(640, 800);
    const grande = await photo(1800, 2400);
    (safeGetImage as jest.Mock).mockImplementation(async (url: string) => ({
      buffer: url.includes('grande') ? grande : chica,
      contentType: 'image/jpeg',
    }));
    const r = await service.buildForEvent('org1', event.id);
    expect(r.artwork!.source.pageUrl).toBeDefined();
    expect(r.artwork!.source.width).toBeGreaterThanOrEqual(1800);
    expect(r.artwork!.source.quality?.minSide).toBeGreaterThanOrEqual(1800);
    // la que no se usó sigue ofrecida
    expect(r.artwork!.offered?.map((o) => o.id)).toEqual(['commons-chica']);

    // Dos imágenes iguales: no hay margen, se queda la primera (el orden de siempre).
    const iguales = await photo(1200, 1600);
    (safeGetImage as jest.Mock).mockImplementation(async () => ({
      buffer: iguales,
      contentType: 'image/jpeg',
    }));
    const event2 = makeEvent({ id: 'cmevent0002abcdefghij' });
    const { service: s2, find: find2 } = setup(event2);
    find2.mockResolvedValue({
      auto: first,
      eligible: [first, second],
      offered: [second],
      notes: [],
    });
    const r2 = await s2.buildForEvent('org1', event2.id);
    expect(r2.artwork!.offered?.map((o) => o.id)).toEqual(['commons-grande']);
  });

  it('un evento de otra organización no existe para el servicio', async () => {
    const { service, prisma } = setup(makeEvent());
    prisma.event.findFirst.mockResolvedValueOnce(null as never);
    const r = await service.buildForEvent('otra-org', 'cmevent0001abcdefghij');
    expect(r.notes[0]).toMatch(/No se encontró/);
  });
});

describe('servir el arte', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bt-art-serve-'));
    process.env.ART_DIR = dir;
  });
  afterEach(() => {
    delete process.env.ART_DIR;
    cleanup(dir);
  });

  async function makeSet() {
    const { buildArtSet } = await import('./art-set');
    const { fallbackArt } = await import('./art-fallback');
    const fb = await fallbackArt('MUSIC');
    return buildArtSet({
      ownerId: 'cmevent0001abcdefghij',
      source: fb.source,
      sourceInfo: {
        kind: 'tipografia',
        label: 'x',
        confidence: 'ninguna',
        attributionRequired: false,
        credit: '',
        width: 1,
        height: 1,
        at: '',
      },
      analysis: fb.analysis,
      focal: fb.focal,
      info: {
        title: 'Noche de Salsa en el Patio',
        startsAt,
        timeZone: 'America/Mexico_City',
        venueName: 'Patio',
        category: 'MUSIC',
      },
    });
  }

  it('entrega JPG, WebP y AVIF a los anchos de la lista y nada más', async () => {
    jest.setTimeout(90000);
    const art = await makeSet();
    const name = 'card-titled';
    const jpg = await resolveArtFile(art.id, `${name}.jpg`, undefined);
    expect(jpg?.contentType).toBe('image/jpeg');
    const webp = await resolveArtFile(art.id, `${name}.webp`, 640);
    expect(webp?.contentType).toBe('image/webp');
    expect((await sharp(webp!.path).metadata()).width).toBe(640);
    const avif = await resolveArtFile(art.id, `${name}.avif`, 320);
    expect(avif?.contentType).toBe('image/avif');
    expect(await resolveArtFile(art.id, `${name}.jpg`, 641)).toBeNull(); // ancho fuera de la lista
    expect(await resolveArtFile(art.id, `${name}.jpg`, 4800)).toBeNull();
    expect(await resolveArtFile(art.id, 'card-titled.gif', undefined)).toBeNull();
    expect(await resolveArtFile(art.id, 'source.jpg', undefined)).toBeNull(); // el original no es público
    expect(await resolveArtFile('../../etc', 'card-titled.jpg', undefined)).toBeNull();
    expect(await resolveArtFile('nadaaa-zzzzzz', 'card-titled.jpg', undefined)).toBeNull();
  });
});
