/**
 * Buscador de arte: pregunta a las fuentes (detrás de una interfaz común), con tiempo límite y caché, y
 * decide qué se aplica solo y qué solo se ofrece al promotor.
 *
 * Prioridad (Adam): lo que sube el promotor (no pasa por aquí) > licencia abierta > perfil oficial de un
 * servicio de música > portada de disco. Solo se aplica solo lo que coincide por nombre exacto (o casi),
 * sin homónimos y con licencia abierta; todo lo demás (dudoso o sin permiso claro) se ofrece y el promotor
 * decide con un toque, confirmando que tiene permiso cuando la imagen no trae licencia abierta.
 */
import { Logger } from '@nestjs/common';
import { isConfident, normalizeName } from './name-match';
import { HttpStatusError, safeGetJson } from './safe-fetch';
import { TtlCache } from './ttl-cache';
import { CommonsSource } from './sources/commons.source';
import { DeezerSource } from './sources/deezer.source';
import { ItunesSource } from './sources/itunes.source';
import {
  hasOpenLicense,
  type ArtCandidate,
  type ArtIO,
  type ArtQuery,
  type ArtSource,
  type ArtSubjectKind,
} from './sources/types';

export function subjectKindOf(category: string | null | undefined): ArtSubjectKind {
  switch (category) {
    case 'MUSIC':
    case 'FESTIVAL':
      return 'musica';
    case 'COMEDY':
    case 'STANDUP':
      return 'comedia';
    case 'SPORTS':
      return 'deporte';
    case 'THEATER':
      return 'teatro';
    default:
      return 'otro';
  }
}

export type ArtSearchResult = {
  /** Lo que se puede aplicar sin preguntar (nombre exacto, sin homónimos Y licencia abierta); null = nada seguro. */
  auto: ArtCandidate | null;
  /**
   * Todas las que cumplen lo mismo que `auto` (la primera es `auto`). Entre ellas se puede elegir por calidad;
   * nunca entra una imagen sin permiso claro.
   */
  eligible: ArtCandidate[];
  /** Lo demás: homónimos, nombres parecidos, portadas de disco. */
  offered: ArtCandidate[];
  /** Qué pasó con cada fuente (para la bitácora y el panel). */
  notes: string[];
};

const SOURCE_ORDER: Record<ArtCandidate['source'], number> = { commons: 0, deezer: 1, itunes: 2 };

export function defaultSources(): ArtSource[] {
  return [new CommonsSource(), new DeezerSource(), new ItunesSource()];
}

/** Wikimedia pide ir despacio: una petición a la vez por servidor, con pausa, y un reintento si dice 429. */
const GAP_MS: Record<string, number> = {
  'commons.wikimedia.org': 700,
  'www.wikidata.org': 700,
  'api.deezer.com': 120,
  'itunes.apple.com': 120,
};

export function defaultIO(cache = new TtlCache<unknown>(24 * 60 * 60 * 1000, 800)): ArtIO {
  const tails = new Map<string, Promise<unknown>>();
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Pone la petición en la cola de su servidor y deja pasar el tiempo mínimo entre una y otra. */
  const queued = <T>(host: string, job: () => Promise<T>): Promise<T> => {
    const prev = tails.get(host) ?? Promise.resolve();
    const run = prev
      .catch(() => undefined)
      .then(async () => {
        try {
          return await job();
        } finally {
          await pause(GAP_MS[host] ?? 0);
        }
      });
    tails.set(host, run);
    return run;
  };

  const get = async (url: string): Promise<unknown> => {
    const host = new URL(url).hostname;
    for (let attempt = 0; ; attempt++) {
      try {
        return await queued(host, () => safeGetJson<unknown>(url, { timeoutMs: 6_000 }));
      } catch (error) {
        if (attempt < 2 && error instanceof HttpStatusError && error.status === 429) {
          await pause(Math.min(error.retryAfterMs ?? 3_000, 10_000));
          continue;
        }
        throw error;
      }
    }
  };

  return { json: <T>(url: string) => cache.remember(url, () => get(url)) as Promise<T> };
}

const SOURCE_TIMEOUT_MS = 14_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}: tardó más de ${ms / 1000} s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export class ArtSearch {
  private readonly logger = new Logger(ArtSearch.name);
  private readonly results = new TtlCache<ArtSearchResult>(6 * 60 * 60 * 1000, 300);

  constructor(
    private readonly sources: ArtSource[] = defaultSources(),
    private readonly io: ArtIO = defaultIO()
  ) {}

  async find(query: ArtQuery): Promise<ArtSearchResult> {
    const key = `${query.kind}|${query.name.toLowerCase()}|${query.minSide}`;
    return this.results.remember(key, () => this.run(query));
  }

  private async run(query: ArtQuery): Promise<ArtSearchResult> {
    const notes: string[] = [];
    const active = this.sources.filter((s) => s.supports(query.kind));
    const settled = await Promise.allSettled(
      active.map((s) => withTimeout(s.search(query, this.io), SOURCE_TIMEOUT_MS, s.id))
    );
    const all: ArtCandidate[] = [];
    settled.forEach((r, i) => {
      const id = active[i].id;
      if (r.status === 'fulfilled') {
        notes.push(`${id}: ${r.value.length} resultado(s)`);
        all.push(...r.value);
      } else {
        notes.push(`${id}: no respondió (${(r.reason as Error).message})`);
        this.logger.warn(`Fuente de arte ${id}: ${(r.reason as Error).message}`);
      }
    });
    all.sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]);
    // Una portada de disco no dice de quién es: si otra fuente avisa que ese nombre lo comparten varios
    // artistas, la portada tampoco se aplica sola (Daniel Rodríguez: Deezer tenía tres y la del disco era de otro).
    const shared = new Set(all.filter((c) => c.ambiguous).map((c) => normalizeName(c.matchedName)));
    for (const c of all) {
      if (c.source === 'itunes' && shared.has(normalizeName(c.matchedName))) c.ambiguous = true;
    }
    // Regla de Adam: una imagen sin permiso claro nunca se elige sola. Deezer y Apple Music se ofrecen y el
    // promotor confirma que puede usarlas; solo la licencia abierta se aplica sin preguntar.
    const eligible = all.filter((c) => isConfident(c.verdict) && !c.ambiguous && hasOpenLicense(c));
    const auto = eligible[0] ?? null;
    const offered = all.filter((c) => c !== auto).slice(0, 8);
    return { auto, eligible, offered, notes };
  }
}
