import { ArtSearch } from '../art-search';
import { CommonsSource, isOpenLicense } from './commons.source';
import { DeezerSource } from './deezer.source';
import { ItunesSource } from './itunes.source';
import type { ArtIO, ArtQuery } from './types';

const HASH = 'a'.repeat(32);
const pic = (hash = HASH) =>
  `https://cdn-images.dzcdn.net/images/artist/${hash}/1000x1000-000000-80-0-0.jpg`;

/** IO falso: responde por trozo de la URL, y falla fuerte si algo no se esperaba. */
function io(routes: Array<[string, unknown]>): ArtIO & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async json<T>(url: string): Promise<T> {
      calls.push(url);
      const hit = routes.find(([part]) => url.includes(part));
      if (!hit) throw new Error(`URL sin ruta en la prueba: ${url}`);
      return hit[1] as T;
    },
  };
}

const q = (name: string, kind: ArtQuery['kind'] = 'musica'): ArtQuery => ({
  name,
  kind,
  minSide: 600,
});

describe('Deezer', () => {
  const src = new DeezerSource();

  it('deja pasar solo al artista con ese nombre (no a «Gloria Estefan»)', async () => {
    const out = await src.search(
      q('Daniel Boaventura'),
      io([
        [
          'deezer.com/search/artist',
          {
            data: [
              { id: 1, name: 'Daniel Boaventura', picture_xl: pic(), nb_fan: 22876 },
              { id: 2, name: 'Gloria Estefan', picture_xl: pic('b'.repeat(32)), nb_fan: 298854 },
            ],
          },
        ],
      ])
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      matchedName: 'Daniel Boaventura',
      verdict: 'exacta',
      ambiguous: false,
    });
  });

  it('con dos homónimos parejos, ninguno se aplica solo', async () => {
    const out = await src.search(
      q('Carlos Rivera'),
      io([
        [
          'search/artist',
          {
            data: [
              { id: 1, name: 'Carlos Rivera', picture_xl: pic(), nb_fan: 50000 },
              { id: 2, name: 'Carlos Rivera', picture_xl: pic('c'.repeat(32)), nb_fan: 30000 },
            ],
          },
        ],
      ])
    );
    expect(out).toHaveLength(2);
    expect(out.every((c) => c.ambiguous)).toBe(true);
  });

  it('si uno tiene 5 veces más seguidores, ese es el artista y el otro solo se ofrece', async () => {
    const out = await src.search(
      q('Carlos Rivera'),
      io([
        [
          'search/artist',
          {
            data: [
              { id: 1, name: 'Carlos Rivera', picture_xl: pic(), nb_fan: 1_300_000 },
              { id: 2, name: 'Carlos Rivera', picture_xl: pic('c'.repeat(32)), nb_fan: 800 },
            ],
          },
        ],
      ])
    );
    expect(out.map((c) => c.ambiguous)).toEqual([false, true]);
  });

  it('ignora a quien no tiene foto (identificador vacío)', async () => {
    const out = await src.search(
      q('Sin Foto'),
      io([
        [
          'search/artist',
          {
            data: [
              {
                id: 9,
                name: 'Sin Foto',
                picture_xl:
                  'https://cdn-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg',
                nb_fan: 5,
              },
            ],
          },
        ],
      ])
    );
    expect(out).toEqual([]);
  });

  it('un nombre contenido en otro es duda', async () => {
    const out = await src.search(
      q('Mijares'),
      io([
        [
          'search/artist',
          { data: [{ id: 3, name: 'Manuel Mijares', picture_xl: pic(), nb_fan: 400000 }] },
        ],
      ])
    );
    expect(out[0].verdict).toBe('duda');
  });
});

describe('Apple Music', () => {
  const src = new ItunesSource();
  const album = (artistName: string, date: string, n: number) => ({
    artistName,
    collectionName: `Disco ${n}`,
    artworkUrl100: `https://is1-ssl.mzstatic.com/image/thumb/Music/${n}/100x100bb.jpg`,
    releaseDate: date,
  });

  it('pide la portada grande y empieza por la más reciente', async () => {
    const out = await src.search(
      q('Daniel Boaventura'),
      io([
        [
          'itunes.apple.com/search',
          {
            results: [
              album('Daniel Boaventura', '2014-01-01', 1),
              album('Daniel Boaventura', '2018-01-01', 2),
            ],
          },
        ],
      ])
    );
    expect(out[0].imageUrl).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music/2/1200x1200bb.jpg'
    );
    expect(out[0].imageKind).toBe('disco');
    expect(out.every((c) => !c.ambiguous)).toBe(true);
  });

  it('si salen artistas distintos con casi el mismo nombre, queda ambiguo', async () => {
    const out = await src.search(
      q('Los Ángeles Azules'),
      io([
        [
          'itunes.apple.com/search',
          {
            results: [
              album('Los Ángeles Azules', '2019-01-01', 1),
              album('Ángeles Azules', '2018-01-01', 2),
            ],
          },
        ],
      ])
    );
    // Mismo grupo escrito con y sin artículo: para el buscador son dos nombres, no se arriesga.
    expect(out.every((c) => c.ambiguous)).toBe(true);
  });
});

describe('Wikidata + Commons', () => {
  const src = new CommonsSource();
  const file = (title: string, w: number, h: number, license: string, artist = 'Naty Tôrres') => ({
    title,
    imageinfo: [
      {
        url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${title.replace('File:', '').replace(/ /g, '_')}`,
        thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${title.replace('File:', '').replace(/ /g, '_')}/2400px-x.jpg`,
        thumbwidth: Math.min(w, 2400),
        thumbheight: Math.round((Math.min(w, 2400) * h) / w),
        width: w,
        height: h,
        mime: 'image/jpeg',
        descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
        extmetadata: {
          LicenseShortName: { value: license },
          Artist: { value: `<a href="x">${artist}</a>` },
          AttributionRequired: { value: 'true' },
          LicenseUrl: { value: 'https://creativecommons.org/licenses/by/2.0' },
        },
      },
    ],
  });

  const wdSearch = {
    search: [
      {
        id: 'Q1',
        label: 'Daniel Boaventura',
        description: 'actor, actor de voz y cantante brasileño',
        match: { type: 'label', text: 'Daniel Boaventura' },
      },
      {
        id: 'Q2',
        label: 'Ao Vivo no México',
        description: '2018 live album by Daniel Boaventura',
        match: { type: 'alias', text: 'Daniel Boaventura Ao Vivo no México' },
      },
    ],
  };

  it('toma la foto grande con licencia abierta de su categoría y deja fuera NC, chicas y firmas', async () => {
    const fake = io([
      ['wbsearchentities', wdSearch],
      [
        'wbgetentities',
        {
          entities: {
            Q1: {
              sitelinks: { eswiki: {}, enwiki: {}, ptwiki: {}, frwiki: {} },
              claims: {
                P18: [{ mainsnak: { datavalue: { value: 'Pequena.jpg' } } }],
                P373: [{ mainsnak: { datavalue: { value: 'Daniel Boaventura' } } }],
              },
            },
          },
        },
      ],
      [
        'generator=categorymembers',
        {
          query: {
            pages: {
              a: file('File:Daniel Boaventura.jpg', 3456, 5184, 'CC BY 2.0'),
              b: file('File:Boaventura NC.jpg', 4000, 3000, 'CC BY-NC 2.0'),
              c: file('File:Daniel Boaventura firma.jpg', 4000, 3000, 'CC BY 2.0'),
              d: file('File:Daniel Boaventura chica.jpg', 300, 400, 'CC BY 2.0'),
            },
          },
        },
      ],
      ['titles=', { query: { pages: { e: file('File:Pequena.jpg', 291, 354, 'CC BY-SA 2.0') } } }],
    ]);
    const out = await src.search(q('Daniel Boaventura'), fake);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      source: 'commons',
      verdict: 'exacta',
      ambiguous: false,
      license: 'CC BY 2.0',
      author: 'Naty Tôrres',
      attributionRequired: true,
      credit: 'Foto: Naty Tôrres · CC BY 2.0',
    });
    expect(out[0].imageUrl).toContain('upload.wikimedia.org');
    expect(out[0].imageUrl).toContain('2400px');
  });

  it('no usa una entidad de otro tipo aunque el nombre coincida (un disco no es el artista)', async () => {
    const fake = io([['wbsearchentities', { search: [wdSearch.search[1]] }]]);
    expect(await src.search(q('Ao Vivo no México'), fake)).toEqual([]);
  });

  it('dos entidades con el mismo nombre y parecidas en fama: ambiguo', async () => {
    const fake = io([
      [
        'wbsearchentities',
        {
          search: [
            {
              id: 'Q1',
              label: 'Luis Miguel',
              description: 'cantante mexicano',
              match: { type: 'label', text: 'Luis Miguel' },
            },
            {
              id: 'Q2',
              label: 'Luis Miguel',
              description: 'cantante español',
              match: { type: 'label', text: 'Luis Miguel' },
            },
          ],
        },
      ],
      [
        'wbgetentities',
        {
          entities: {
            Q1: {
              sitelinks: { a: {}, b: {}, c: {}, d: {} },
              claims: { P18: [{ mainsnak: { datavalue: { value: 'A.jpg' } } }] },
            },
            Q2: { sitelinks: { a: {}, b: {}, c: {} }, claims: {} },
          },
        },
      ],
      ['generator=categorymembers', { query: {} }],
      ['titles=', { query: { pages: { a: file('File:A.jpg', 2000, 3000, 'CC BY-SA 4.0') } } }],
    ]);
    const out = await src.search(q('Luis Miguel'), fake);
    expect(out[0].ambiguous).toBe(true);
  });

  it('si otras personas se llaman igual, las fotos de la categoría solo se ofrecen y la imagen principal de Wikidata sí vale', async () => {
    const fake = io([
      [
        'wbsearchentities',
        {
          search: [
            {
              id: 'Q1',
              label: 'Carlos Rivera',
              description: 'cantante y actor mexicano',
              match: { type: 'label', text: 'Carlos Rivera' },
            },
            {
              id: 'Q2',
              label: 'Carlos Rivera',
              description: 'baloncestista puertorriqueño',
              match: { type: 'label', text: 'Carlos Rivera' },
            },
          ],
        },
      ],
      [
        'wbgetentities',
        {
          entities: {
            Q1: {
              sitelinks: { a: {}, b: {}, c: {}, d: {}, e: {}, f: {} },
              claims: {
                P18: [{ mainsnak: { datavalue: { value: 'Principal.jpg' } } }],
                P373: [{ mainsnak: { datavalue: { value: 'Carlos Rivera' } } }],
              },
            },
          },
        },
      ],
      [
        'generator=categorymembers',
        {
          query: {
            pages: {
              z: file(
                'File:Otro Carlos Rivera militar.jpg',
                2250,
                2250,
                'Public domain',
                'Ejército'
              ),
            },
          },
        },
      ],
      ['titles=', { query: { pages: { a: file('File:Principal.jpg', 1600, 1000, 'CC BY 3.0') } } }],
    ]);
    const out = await src.search(q('Carlos Rivera'), fake);
    const byFile = (part: string) => out.find((c) => c.imageUrl.includes(part))!;
    expect(byFile('Principal').ambiguous).toBe(false);
    expect(byFile('militar').ambiguous).toBe(true);
    expect(out[0].imageUrl).toContain('Principal');
  });

  it('nunca usa banderas, escudos ni logotipos, ni siquiera si Wikidata los da como imagen principal', async () => {
    const main = (v: string) => ({ mainsnak: { datavalue: { value: v } } });
    const fake = io([
      [
        'wbsearchentities',
        {
          search: [
            {
              id: 'Q9',
              label: 'selección de fútbol de México',
              description: 'equipo nacional de fútbol de México',
              match: { type: 'label', text: 'selección de fútbol de México' },
            },
          ],
        },
      ],
      [
        'wbgetentities',
        {
          entities: {
            Q9: {
              sitelinks: { a: {}, b: {}, c: {}, d: {}, e: {}, f: {} },
              claims: {
                P18: [
                  main('Flag of Mexico.svg'),
                  main('Mexico team crest.jpg'),
                  main('Escudo de la Federación.png'),
                  main('Seleccion mexicana celebrando.jpg'),
                ],
              },
            },
          },
        },
      ],
      [
        'titles=',
        {
          query: {
            pages: {
              a: file('File:Flag of Mexico.svg', 2400, 1371, 'Public domain'),
              b: file('File:Mexico team crest.jpg', 2000, 2000, 'Public domain'),
              c: file('File:Escudo de la Federación.png', 2000, 2000, 'Public domain'),
              d: file('File:Seleccion mexicana celebrando.jpg', 3000, 2000, 'CC BY 2.0'),
            },
          },
        },
      ],
    ]);
    const out = await src.search(q('selección de fútbol de México', 'deporte'), fake);
    expect(out.map((c) => c.imageUrl)).toEqual([expect.stringContaining('celebrando')]);
  });

  it('sin P373 usa la categoría que lleva el nombre de la persona (Daniel Boaventura)', async () => {
    const fake = io([
      ['wbsearchentities', { search: [wdSearch.search[0]] }],
      ['wbgetentities', { entities: { Q1: { sitelinks: { a: {}, b: {}, c: {} }, claims: {} } } }],
      [
        'Category%3ADaniel%20Boaventura',
        { query: { pages: { a: file('File:Daniel Boaventura.jpg', 3456, 5184, 'CC BY 2.0') } } },
      ],
    ]);
    const out = await src.search(q('Daniel Boaventura'), fake);
    expect(out).toHaveLength(1);
    expect(out[0].ambiguous).toBe(false);
  });

  it('licencias: abiertas sí, con NC o ND no', () => {
    expect(isOpenLicense('CC BY 2.0')).toBe(true);
    expect(isOpenLicense('CC BY-SA 4.0')).toBe(true);
    expect(isOpenLicense('CC0')).toBe(true);
    expect(isOpenLicense('Public domain')).toBe(true);
    expect(isOpenLicense('CC BY-NC 2.0')).toBe(false);
    expect(isOpenLicense('CC BY-ND 4.0')).toBe(false);
    expect(isOpenLicense('Fair use')).toBe(false);
    expect(isOpenLicense(undefined)).toBe(false);
  });
});

describe('ArtSearch: qué se aplica solo y qué se ofrece', () => {
  const deezer = (nb_fan: number, name = 'Daniel Boaventura') => ({
    data: [{ id: 1, name, picture_xl: pic(), nb_fan, link: 'https://www.deezer.com/artist/1' }],
  });

  it('con Commons vacío el perfil de Deezer y la portada del disco solo se ofrecen (sin permiso claro no se elige solo)', async () => {
    const search = new ArtSearch(
      [new CommonsSource(), new DeezerSource(), new ItunesSource()],
      io([
        ['wbsearchentities', { search: [] }],
        ['api.deezer.com', deezer(22876)],
        [
          'itunes.apple.com',
          {
            results: [
              {
                artistName: 'Daniel Boaventura',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg',
                releaseDate: '2018-01-01',
              },
            ],
          },
        ],
      ])
    );
    const r = await search.find(q('Daniel Boaventura'));
    expect(r.auto).toBeNull();
    expect(r.offered.map((c) => c.source)).toEqual(['deezer', 'itunes']);
  });

  it('un nombre dudoso no se aplica: solo se ofrece', async () => {
    const search = new ArtSearch(
      [new DeezerSource()],
      io([['api.deezer.com', deezer(400000, 'Manuel Mijares')]])
    );
    const r = await search.find(q('Mijares'));
    expect(r.auto).toBeNull();
    expect(r.offered[0].verdict).toBe('duda');
  });

  it('una fuente caída no tumba la búsqueda y queda anotada', async () => {
    const failing = {
      id: 'commons' as const,
      supports: () => true,
      search: async () => {
        throw new Error('boom');
      },
    };
    const search = new ArtSearch(
      [failing, new DeezerSource()],
      io([['api.deezer.com', deezer(5000)]])
    );
    const r = await search.find(q('Daniel Boaventura'));
    expect(r.auto).toBeNull();
    expect(r.offered.map((c) => c.source)).toEqual(['deezer']);
    expect(r.notes.join(' ')).toContain('commons: no respondió (boom)');
  });

  it('deporte y teatro no le preguntan a servicios de música', async () => {
    const fake = io([['wbsearchentities', { search: [] }]]);
    const search = new ArtSearch(
      [new CommonsSource(), new DeezerSource(), new ItunesSource()],
      fake
    );
    await search.find(q('Pumas UNAM', 'deporte'));
    expect(fake.calls.some((u) => u.includes('deezer') || u.includes('itunes'))).toBe(false);
  });
});
