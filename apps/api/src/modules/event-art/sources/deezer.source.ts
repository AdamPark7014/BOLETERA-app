import { isConfident, matchName } from '../name-match';
import { candidateId, type ArtCandidate, type ArtIO, type ArtQuery, type ArtSource } from './types';

type DeezerArtist = {
  id: number;
  name: string;
  link?: string;
  picture_xl?: string;
  picture_big?: string;
  nb_fan?: number;
};

/** Con 5 veces más seguidores que el siguiente homónimo, el primero es «el» artista. */
const DOMINANCE = 5;
const MIN_FANS = 1000;

/**
 * Perfil oficial del artista en Deezer (1000×1000). No hay licencia abierta: es la imagen que el propio
 * artista publica en el servicio; el panel muestra de dónde salió y el promotor decide si la deja.
 */
export class DeezerSource implements ArtSource {
  readonly id = 'deezer' as const;

  supports(kind: ArtQuery['kind']) {
    return kind === 'musica' || kind === 'comedia' || kind === 'otro';
  }

  async search(query: ArtQuery, io: ArtIO): Promise<ArtCandidate[]> {
    const url = `https://api.deezer.com/search/artist?q=${encodeURIComponent(query.name)}&limit=10`;
    const res = await io.json<{ data?: DeezerArtist[] }>(url);
    const rows = (res.data ?? [])
      .map((a) => ({ a, verdict: matchName(query.name, a.name) }))
      .filter((r) => r.verdict !== 'no');
    if (!rows.length) return [];

    const confident = rows.filter((r) => isConfident(r.verdict));
    const ranked = [...confident].sort((x, y) => (y.a.nb_fan ?? 0) - (x.a.nb_fan ?? 0));
    const top = ranked[0];
    const second = ranked[1];
    const ambiguous =
      confident.length > 1 &&
      !(
        (top.a.nb_fan ?? 0) >= MIN_FANS &&
        (top.a.nb_fan ?? 0) >= DOMINANCE * Math.max(1, second?.a.nb_fan ?? 0)
      );

    const out: ArtCandidate[] = [];
    for (const { a, verdict } of rows) {
      const imageUrl = a.picture_xl || a.picture_big || '';
      // Sin foto, Deezer devuelve una dirección con el identificador vacío («/artist//1000x1000…»).
      if (!/\/images\/artist\/[a-f0-9]{32}\//.test(imageUrl)) continue;
      const isTop = a === top?.a;
      out.push({
        id: candidateId('deezer', imageUrl),
        source: 'deezer',
        sourceLabel: 'Perfil oficial en Deezer',
        matchedName: a.name,
        verdict: verdict === 'no' ? 'duda' : verdict,
        ambiguous: isConfident(verdict) ? ambiguous || !isTop : false,
        imageUrl,
        width: 1000,
        height: 1000,
        imageKind: 'perfil',
        license: 'Imagen oficial del perfil',
        pageUrl: a.link,
        attributionRequired: false,
        credit: '',
      });
    }
    // Solo el mejor de cada nombre: los demás homónimos se ofrecen, no se mezclan.
    return out.slice(0, 3);
  }
}
