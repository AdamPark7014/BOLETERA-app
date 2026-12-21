import { ArtSearch } from './art-search';
import type { ArtCandidate, ArtSource } from './sources/types';

function candidate(over: Partial<ArtCandidate>): ArtCandidate {
  return {
    id: `${over.source}-1`,
    source: 'deezer',
    sourceLabel: 'x',
    matchedName: 'Daniel Rodriguez',
    verdict: 'exacta',
    ambiguous: false,
    imageUrl: 'https://cdn-images.dzcdn.net/a.jpg',
    width: 1000,
    height: 1000,
    imageKind: 'perfil',
    attributionRequired: false,
    credit: '',
    ...over,
  };
}

function source(id: ArtSource['id'], rows: ArtCandidate[]): ArtSource {
  return { id, supports: () => true, search: async () => rows };
}

const io = { json: async () => ({}) as never };

describe('ArtSearch', () => {
  it('la prioridad es licencia abierta, luego perfil oficial, luego portada de disco', async () => {
    const s = new ArtSearch(
      [
        source('itunes', [candidate({ source: 'itunes', imageKind: 'disco' })]),
        source('deezer', [candidate({ source: 'deezer' })]),
        source('commons', [
          candidate({ source: 'commons', imageKind: 'foto', attributionRequired: true }),
        ]),
      ],
      io
    );
    const r = await s.find({ name: 'Daniel Rodriguez', kind: 'musica', minSide: 600 });
    expect(r.auto?.source).toBe('commons');
    expect(r.offered.map((c) => c.source)).toEqual(['deezer', 'itunes']);
  });

  it('un nombre compartido por varios artistas no deja que la portada de un disco se aplique sola', async () => {
    const s = new ArtSearch(
      [
        source('deezer', [candidate({ source: 'deezer', ambiguous: true })]),
        source('itunes', [candidate({ source: 'itunes', imageKind: 'disco', ambiguous: false })]),
      ],
      io
    );
    const r = await s.find({ name: 'Daniel Rodriguez', kind: 'musica', minSide: 600 });
    expect(r.auto).toBeNull();
    expect(r.offered).toHaveLength(2);
    expect(r.offered.every((c) => c.ambiguous)).toBe(true);
  });

  it('si el perfil oficial sí es el dominante, gana aunque la portada del disco sea dudosa', async () => {
    const s = new ArtSearch(
      [
        source('deezer', [
          candidate({ source: 'deezer', matchedName: 'Carlos Rivera', ambiguous: false }),
        ]),
        source('itunes', [
          candidate({ source: 'itunes', matchedName: 'Carlos Rivera', imageKind: 'disco' }),
        ]),
      ],
      io
    );
    const r = await s.find({ name: 'Carlos Rivera', kind: 'musica', minSide: 600 });
    expect(r.auto?.source).toBe('deezer');
  });

  it('una fuente caída no tumba la búsqueda: queda la nota y se usa lo que sí respondió', async () => {
    const broken: ArtSource = {
      id: 'commons',
      supports: () => true,
      search: async () => {
        throw new Error('429');
      },
    };
    const s = new ArtSearch([broken, source('deezer', [candidate({ source: 'deezer' })])], io);
    const r = await s.find({ name: 'Otro Artista', kind: 'musica', minSide: 600 });
    expect(r.auto?.source).toBe('deezer');
    expect(r.notes.join(' ')).toContain('commons: no respondió');
  });

  it('un nombre en duda se ofrece pero no se aplica solo', async () => {
    const s = new ArtSearch(
      [source('deezer', [candidate({ source: 'deezer', verdict: 'duda', matchedName: 'Daniel' })])],
      io
    );
    const r = await s.find({ name: 'Daniel Boa', kind: 'musica', minSide: 600 });
    expect(r.auto).toBeNull();
    expect(r.offered).toHaveLength(1);
  });
});
