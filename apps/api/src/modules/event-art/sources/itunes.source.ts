import { isConfident, matchName } from '../name-match';
import { candidateId, type ArtCandidate, type ArtIO, type ArtQuery, type ArtSource } from './types';

type ItunesAlbum = {
  artistName?: string;
  collectionName?: string;
  collectionViewUrl?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  wrapperType?: string;
};

/**
 * Portada de un disco en Apple Music. Es el último recurso: la portada casi siempre trae letras
 * escritas, así que el análisis la marca (`hasText`) y no se le pone el título encima.
 */
export class ItunesSource implements ArtSource {
  readonly id = 'itunes' as const;

  supports(kind: ArtQuery['kind']) {
    return kind === 'musica' || kind === 'comedia';
  }

  async search(query: ArtQuery, io: ArtIO): Promise<ArtCandidate[]> {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query.name)}&media=music&entity=album&limit=12&country=mx`;
    const res = await io.json<{ results?: ItunesAlbum[] }>(url);
    const rows = (res.results ?? [])
      .filter((r) => r.artistName && r.artworkUrl100)
      .map((r) => ({ r, verdict: matchName(query.name, r.artistName!) }))
      .filter((x) => x.verdict !== 'no');
    if (!rows.length) return [];

    // Un solo artista debe aparecer en las portadas; si son varios nombres distintos, no se sabe cuál es.
    const names = new Set(
      rows.filter((x) => isConfident(x.verdict)).map((x) => x.r.artistName!.toLowerCase())
    );
    const ambiguous = names.size > 1;

    // La portada más reciente representa mejor al artista hoy.
    const sorted = [...rows].sort(
      (a, b) =>
        Number(isConfident(b.verdict)) - Number(isConfident(a.verdict)) ||
        String(b.r.releaseDate ?? '').localeCompare(String(a.r.releaseDate ?? ''))
    );
    const out: ArtCandidate[] = [];
    for (const { r, verdict } of sorted) {
      const imageUrl = r.artworkUrl100!.replace(/\/\d+x\d+(bb|cc)?(\.\w+)$/, '/1200x1200bb$2');
      if (out.some((c) => c.imageUrl === imageUrl)) continue;
      out.push({
        id: candidateId('itunes', imageUrl),
        source: 'itunes',
        sourceLabel: 'Portada de disco en Apple Music',
        matchedName: r.artistName!,
        verdict: verdict === 'no' ? 'duda' : verdict,
        ambiguous: isConfident(verdict) ? ambiguous : false,
        imageUrl,
        width: 1200,
        height: 1200,
        imageKind: 'disco',
        license: `Portada de «${r.collectionName ?? 'disco'}»`,
        pageUrl: r.collectionViewUrl,
        attributionRequired: false,
        credit: '',
      });
      if (out.length >= 2) break;
    }
    return out;
  }
}
