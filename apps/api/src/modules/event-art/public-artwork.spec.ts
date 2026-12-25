import { ART_VARIANT_NAMES, type ArtImageFiles, type Artwork } from './art-types';
import { walletEventView } from '../orders/orders.service';
import { eventHueOf, liteArtworkOf, publicArtwork } from './public-artwork';

function files(name: string): ArtImageFiles {
  const base = `/media/art/abc123/${name}`;
  return {
    name,
    width: 1200,
    height: 1600,
    focal: { x: 0.54, y: 0.12 },
    jpg: `${base}.jpg`,
    webp: `${base}.webp`,
    avif: `${base}.avif`,
    widths: [320, 640, 1200],
  };
}

function artwork(over: Partial<Artwork> = {}): Artwork {
  const variants = Object.fromEntries(
    ART_VARIANT_NAMES.map((n) => [
      n,
      { ratio: '3:4', mode: 'recorte', clean: files(`${n}-clean`), titled: files(`${n}-titled`) },
    ])
  ) as unknown as Artwork['variants'];
  return {
    version: 1,
    id: 'abc123',
    updatedAt: '2026-12-21T00:00:00.000Z',
    source: {
      kind: 'commons',
      label: 'Foto de Wikimedia Commons',
      matchedName: 'Daniel Boaventura',
      confidence: 'exacta',
      author: 'Naty Tôrres',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
      pageUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
      attributionRequired: true,
      credit: 'Foto: Naty Tôrres · CC BY 2.0',
      width: 1920,
      height: 2880,
      at: '2026-12-21T00:00:00.000Z',
    },
    focal: {
      x: 0.54,
      y: 0.1,
      face: { x: 0.44, y: 0.03, w: 0.2, h: 0.14 },
      subject: null,
      by: 'ia',
    },
    palette: {
      dominant: '#0e0b10',
      accent: '#6b1d22',
      hue: 356,
      dark: '#050405',
      light: '#d9a183',
      text: '#ffffff',
      colors: ['#0e0b10', '#6b1d22'],
    },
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
    variants,
    inputKey: 'secreto-de-busqueda',
    urlTemplate: '/media/art/{id}/{name}.{ext}?w={w}',
    offered: [
      {
        id: 'x',
        kind: 'deezer',
        label: 'x',
        matchedName: 'otro',
        confidence: 'duda',
        previewUrl: 'https://cdn-images.dzcdn.net/a.jpg',
        credit: '',
        permission: 'sin-confirmar',
      },
    ],
    ...over,
  };
}

describe('contrato público del arte', () => {
  it('el detalle trae los siete tamaños, el punto focal y el crédito, y no los datos de edición', () => {
    const out = publicArtwork(artwork())!;
    expect(Object.keys(out.variants).sort()).toEqual([...ART_VARIANT_NAMES].sort());
    expect(out.eventHue).toBe(356);
    expect(out.focal.face).not.toBeNull();
    expect(out.source.credit).toBe('Foto: Naty Tôrres · CC BY 2.0');
    const json = JSON.stringify(out);
    expect(json).not.toContain('inputKey');
    expect(json).not.toContain('offered');
    expect(json).not.toContain('secreto-de-busqueda');
    expect(json).not.toContain('textBox');
    expect(json).not.toContain('matchedName');
    expect(json).not.toContain('dzcdn');
  });

  it('sin licencia que lo exija no hay crédito que mostrar', () => {
    const base = artwork();
    const out = publicArtwork({
      ...base,
      source: { ...base.source, attributionRequired: false, credit: 'Foto: alguien' },
    })!;
    expect(out.source.credit).toBe('');
    expect(
      liteArtworkOf({ ...base, source: { ...base.source, attributionRequired: false } })!.credit
    ).toBe('');
  });

  it('la lista trae los mismos siete tamaños pero sin análisis ni fuente completa', () => {
    const out = liteArtworkOf(artwork())!;
    expect(Object.keys(out.variants)).toHaveLength(7);
    expect(out.variants.card.titled?.webp).toContain('card-titled.webp');
    expect(out.kind).toBe('commons');
    expect(out.icon).toBe('mic');
    expect(out.eventHue).toBe(356);
    expect(JSON.stringify(out)).not.toContain('licenseUrl');
    expect(JSON.stringify(out)).not.toContain('offered');
  });

  it('las marcas de portada salen tal como están guardadas, en el detalle y en las listas', () => {
    for (const [aptaPortada, personaReconocible] of [
      [true, false],
      [false, true],
    ]) {
      const marked = artwork({ aptaPortada, personaReconocible });
      expect(publicArtwork(marked)).toMatchObject({ aptaPortada, personaReconocible });
      expect(liteArtworkOf(marked)).toMatchObject({ aptaPortada, personaReconocible });
    }
  });

  it('sin marca (o con algo que no es booleano) las llaves no van: la web no la toma por «no apta»', () => {
    const texto = { aptaPortada: 'true', personaReconocible: 1 } as unknown as Partial<Artwork>;
    // Con una persona en el análisis tampoco se deduce nada.
    for (const sin of [artwork(), artwork(texto)]) {
      for (const out of [publicArtwork(sin)!, liteArtworkOf(sin)!]) {
        expect(out).not.toHaveProperty('aptaPortada');
        expect(out).not.toHaveProperty('personaReconocible');
      }
    }
  });

  it('sin arte o con un JSON roto devuelve null para que cada pantalla use su respaldo', () => {
    expect(publicArtwork(null)).toBeNull();
    expect(publicArtwork({})).toBeNull();
    expect(publicArtwork({ version: 2 })).toBeNull();
    expect(liteArtworkOf('texto')).toBeNull();
    const incompleto = artwork();
    delete (incompleto.variants as Partial<Artwork['variants']>).banner;
    expect(publicArtwork(incompleto)).toBeNull();
  });

  it('el matiz del tema: el guardado; si falta, el del color vivo; si no hay, 38 (dorado)', () => {
    const base = artwork();
    expect(eventHueOf(base)).toBe(356);
    const sinHue = { ...base, palette: { ...base.palette, hue: undefined as unknown as number } };
    expect(eventHueOf({ ...sinHue, palette: { ...sinHue.palette, accent: '#2457C5' } })).toBe(221);
    expect(eventHueOf({ ...sinHue, palette: { ...sinHue.palette, accent: '#A68A6B' } })).toBe(38);
  });

  it('la cartera lleva el arte del evento para pintar el boleto, y null si no hay', () => {
    const row = {
      id: 'e1',
      title: 'Concierto',
      startsAt: new Date('2027-01-10T03:00:00Z'),
      doorsAt: null,
      status: 'SCHEDULED',
      cancelledAt: null,
      cancellationReason: null,
      rescheduledFrom: null,
      venue: { id: 'v1', name: 'Foro' },
    };
    expect(walletEventView(row).artwork).toBeNull();
    const withArt = walletEventView({
      ...row,
      image: '/media/art/abc123/poster-titled.jpg',
      artwork: artwork(),
    });
    expect(withArt.artwork?.variants.poster.titled?.jpg).toContain('poster-titled.jpg');
    expect(withArt.image).toContain('poster-titled');
  });
});
