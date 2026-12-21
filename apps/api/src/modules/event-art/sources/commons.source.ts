import { matchName, normalizeName } from '../name-match';
import {
  candidateId,
  type ArtCandidate,
  type ArtIO,
  type ArtQuery,
  type ArtSource,
  type ArtSubjectKind,
} from './types';

/**
 * Wikidata + Wikimedia Commons: la única fuente con licencia abierta verificable. Se busca la entidad por
 * nombre EXACTO, se comprueba por su descripción que sea del tipo que se busca (cantante, equipo, obra…),
 * y solo entonces se piden sus fotos. Cada foto trae su autor y su licencia, que se muestran donde se usa.
 */

type WdHit = {
  id: string;
  label?: string;
  description?: string;
  match?: { type?: string; text?: string };
};

type WdEntity = {
  sitelinks?: Record<string, unknown>;
  claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>>;
};

type CommonsPage = {
  title: string;
  imageinfo?: Array<{
    url: string;
    thumburl?: string;
    thumbwidth?: number;
    thumbheight?: number;
    width: number;
    height: number;
    mime: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }>;
};

const KIND_WORDS: Record<ArtSubjectKind, RegExp> = {
  musica:
    /cantante|singer|músic|music|banda|band\b|grupo|group|rapper|rapero|\bdj\b|compositor|composer|d[uú]o|orquesta|orchestra|vocal|tr[ií]o|mariachi|ensamble|ensemble|cantautor|songwriter|tenor|bar[ií]tono|soprano/i,
  comedia: /comedian|comediante|humorista|c[oó]mico|stand-?up|actor|actriz|presentador|youtuber/i,
  deporte:
    /club|equipo|team|selecci[oó]n|national|f[uú]tbol|football|soccer|basket|baloncesto|b[eé]isbol|baseball|hockey|rugby|voleibol|volleyball|deportista|athlete|tenista|boxe|piloto|racing|lucha|wrestl/i,
  teatro:
    /obra|play\b|musical|teatro|theat|[oó]pera|opera|ballet|danza|dance|mon[oó]logo|production|compañ[ií]a|company/i,
  otro: /./,
};

const LICENSE_OPEN =
  /^(CC0|CC[- ]BY|Public domain|PD[- ]|Attribution|No restrictions|Copyrighted free use)/i;
const LICENSE_CLOSED = /(\bNC\b|-NC|\bND\b|-ND|fair use|non-free|all rights reserved)/i;
const BAD_TITLE =
  /\b(signature|firma|autograph|map|mapa|flag|bandera|coat of arms|escudo|stadium|estadio|tomb|grave)\b/i;
/**
 * Banderas, escudos nacionales, escudos de equipos y ligas, sellos y logotipos: los símbolos patrios tienen su
 * propia ley en México y un archivo de dominio público no la quita; los escudos de clubes y ligas son marcas.
 * Nunca se eligen solos ni se ofrecen, ni siquiera si Wikidata los da como imagen principal del tema.
 */
const EMBLEM_TITLE =
  /\b(flag|flags|bandera|banderas|coat[ _-]of[ _-]arms|arms of|escudo|escudos|emblem|emblema|crest|badge|insignia|seal|sello|logo|logos|logotipo|shield|himno|blas[oó]n|banner of)\b/i;

export function isOpenLicense(short: string | undefined): boolean {
  if (!short) return false;
  return LICENSE_OPEN.test(short.trim()) && !LICENSE_CLOSED.test(short);
}

function stripHtml(value: string | undefined): string {
  return (value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function claimStrings(entity: WdEntity | undefined, prop: string): string[] {
  return (entity?.claims?.[prop] ?? [])
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v): v is string => typeof v === 'string');
}

const EXTMETA = 'LicenseShortName|LicenseUrl|Artist|AttributionRequired|UsageTerms|Restrictions';

export class CommonsSource implements ArtSource {
  readonly id = 'commons' as const;

  supports() {
    return true;
  }

  async search(query: ArtQuery, io: ArtIO): Promise<ArtCandidate[]> {
    const { hits, sharedName } = await this.entities(query, io);
    if (!hits.length) return [];

    const ids = hits.map((h) => h.id).slice(0, 5);
    const detail = await io.json<{ entities?: Record<string, WdEntity> }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims|sitelinks&format=json`
    );
    const entities = detail.entities ?? {};

    // Varios con el mismo nombre: gana el que es varias veces más conocido (más páginas en Wikipedia).
    const sized = hits
      .slice(0, 5)
      .map((h) => ({ h, links: Object.keys(entities[h.id]?.sitelinks ?? {}).length }))
      .sort((a, b) => b.links - a.links);
    const top = sized[0];
    const second = sized[1];
    const ambiguous =
      sized.length > 1 && !(top.links >= 3 && top.links >= 3 * Math.max(1, second.links));
    const entity = entities[top.h.id];

    const titles = [
      ...claimStrings(entity, 'P18'),
      ...(query.kind === 'deporte' || query.kind === 'teatro' || query.kind === 'otro'
        ? claimStrings(entity, 'P154')
        : []),
    ].slice(0, 4);
    // Categoría de Commons de esa persona o cosa: la que declara Wikidata o, si no, la que lleva su nombre.
    const category = claimStrings(entity, 'P373')[0] ?? top.h.label ?? query.name;

    const pages: CommonsPage[] = [];
    const base = `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=2400&iiextmetadatafilter=${EXTMETA}&format=json`;
    if (titles.length) {
      const joined = titles.map((t) => `File:${t}`).join('|');
      const res = await io.json<{ query?: { pages?: Record<string, CommonsPage> } }>(
        `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(joined)}${base}`
      );
      pages.push(...Object.values(res.query?.pages ?? {}));
    }
    const fromCategory = new Set<string>();
    if (
      category &&
      (query.kind === 'musica' || query.kind === 'comedia' || query.kind === 'otro')
    ) {
      const res = await io.json<{ query?: { pages?: Record<string, CommonsPage> } }>(
        `https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=${encodeURIComponent(`Category:${category}`)}&gcmtype=file&gcmlimit=40${base}`
      );
      for (const p of Object.values(res.query?.pages ?? {})) {
        fromCategory.add(p.title);
        pages.push(p);
      }
    }

    const main = new Set(titles.map((t) => `File:${t.replace(/_/g, ' ')}`));
    const seen = new Set<string>();
    const out: Array<ArtCandidate & { area: number; isMain: boolean }> = [];
    for (const page of pages) {
      if (seen.has(page.title)) continue;
      seen.add(page.title);
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const meta = info.extmetadata ?? {};
      const license = stripHtml(meta.LicenseShortName?.value);
      if (!isOpenLicense(license)) continue;
      if (EMBLEM_TITLE.test(page.title)) continue;
      if (BAD_TITLE.test(page.title) && !main.has(page.title)) continue;
      const isSvg = info.mime === 'image/svg+xml';
      // Un dibujo vectorial de un equipo, una liga o un país es un escudo o una bandera, no una foto.
      if (isSvg && query.kind === 'deporte') continue;
      const okMime = ['image/jpeg', 'image/png', 'image/webp'].includes(info.mime) || isSvg;
      if (!okMime) continue;
      const w = isSvg ? (info.thumbwidth ?? 0) : info.width;
      const h = isSvg ? (info.thumbheight ?? 0) : info.height;
      if (Math.min(w, h) < query.minSide) continue;
      const aspect = w / h;
      const isLogo = isSvg || /logo|escudo/i.test(page.title);
      if (!isLogo && (aspect > 2.3 || aspect < 0.45)) continue;
      const imageUrl =
        info.thumburl && (isSvg || info.width > (info.thumbwidth ?? 0)) ? info.thumburl : info.url;
      const sizeW = imageUrl === info.url ? info.width : (info.thumbwidth ?? w);
      const sizeH = imageUrl === info.url ? info.height : (info.thumbheight ?? h);
      const author = stripHtml(meta.Artist?.value).slice(0, 120);
      const required =
        String(meta.AttributionRequired?.value ?? '').toLowerCase() === 'true' ||
        /^CC[- ]BY/i.test(license);
      out.push({
        id: candidateId('commons', imageUrl),
        source: 'commons',
        sourceLabel: 'Foto con licencia abierta (Wikimedia Commons)',
        matchedName: top.h.label ?? query.name,
        verdict: matchName(query.name, top.h.label ?? '') === 'exacta' ? 'exacta' : 'alta',
        // Si otras personas famosas se llaman igual, una categoría con ese nombre mezcla sus fotos:
        // solo se ofrece. La imagen principal que Wikidata asigna a esta persona sí es de ella.
        ambiguous: ambiguous || (sharedName && !main.has(page.title)),
        imageUrl,
        width: sizeW,
        height: sizeH,
        imageKind: isLogo ? 'logo' : 'foto',
        author: author || undefined,
        license,
        licenseUrl: meta.LicenseUrl?.value,
        pageUrl: info.descriptionurl,
        attributionRequired: required,
        credit: required
          ? `${isLogo ? 'Imagen' : 'Foto'}: ${author || 'Wikimedia Commons'} · ${license}`
          : '',
        area: sizeW * sizeH,
        isMain: main.has(page.title),
      });
    }
    // La imagen principal de Wikidata va primero si es buena; después, la de más resolución.
    out.sort((a, b) => Number(b.isMain) - Number(a.isMain) || b.area - a.area);
    return out.slice(0, 5).map(({ area: _a, isMain: _m, ...c }) => c);
  }

  /** Entidades de Wikidata con el nombre exacto y del tipo que se busca. */
  private async entities(
    query: ArtQuery,
    io: ArtIO
  ): Promise<{ hits: WdHit[]; sharedName: boolean }> {
    const found = new Map<string, WdHit>();
    for (const lang of ['es', 'en']) {
      const res = await io.json<{ search?: WdHit[] }>(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query.name)}&language=${lang}&uselang=${lang}&type=item&limit=10&format=json`
      );
      for (const hit of res.search ?? []) if (!found.has(hit.id)) found.set(hit.id, hit);
    }
    const words = KIND_WORDS[query.kind];
    const isPerson = (hit: WdHit) =>
      !/album|álbum|single|song|canci[oó]n|film|pel[ií]cula|episode|episodio|desambiguaci|disambiguation|category|categor[ií]a/i.test(
        hit.description ?? ''
      );
    // Cuántas cosas con ese nombre exacto hay en Wikidata, de cualquier tipo (futbolista, pastor, político…).
    const sameName = [...found.values()].filter(
      (h) => matchName(query.name, h.label ?? '') === 'exacta' && isPerson(h)
    );
    const hits = [...found.values()].filter((hit) => {
      const verdict = Math.max(
        rank(matchName(query.name, hit.label ?? '')),
        rank(matchName(query.name, hit.match?.text ?? ''))
      );
      if (verdict < 2) return false; // solo exacta o alta
      // Un disco o una canción con el nombre del artista no es el artista.
      if (!isPerson(hit)) return false;
      return words.test(hit.description ?? '') && normalizeName(hit.label ?? '').length > 0;
    });
    return { hits, sharedName: sameName.length > 1 };
  }
}

function rank(v: ReturnType<typeof matchName>): number {
  return v === 'exacta' ? 3 : v === 'alta' ? 2 : v === 'duda' ? 1 : 0;
}
