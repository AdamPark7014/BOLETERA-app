import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ArtSearch, subjectKindOf, type ArtSearchResult } from './art-search';
import { fallbackArt } from './art-fallback';
import { buildArtSet, legacyImages } from './art-set';
import { ART_URL_PREFIX, readSource } from './art-store';
import { measureQuality, pickBest, type ArtQuality } from './art-quality';
import { ArtVision, type ArtVisionResult } from './art-vision';
import type { ArtCandidateView, ArtFocal, ArtSourceInfo, Artwork, Box } from './art-types';
import type { PosterInfo } from './art-copy';
import { copyExternalImage, isExternalImage, isPromoterCopy } from './external-image';
import { ImageRejected, normalizeSource, type SourceImage } from './image-io';
import { isVersusTitle, searchNamesFor } from './name-match';
import { safeGetImage } from './safe-fetch';
import { hasOpenLicense, type ArtCandidate } from './sources/types';
import { TtlCache } from './ttl-cache';
import { eventTimeZone } from '@boletera/shared';

const MEXICO = 'America/Mexico_City';
/** Lado menor mínimo de lo que se acepta como foto principal; más chico se ofrece pero no se aplica solo. */
const MIN_SIDE = 500;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export type ArtUpload = { data: string; mediaType: string };

export type BuildOptions = {
  /** Cartel o foto que subió el promotor: manda sobre todo lo demás. */
  upload?: Buffer;
  /** Una de las opciones que ofreció la búsqueda. */
  candidateId?: string;
  /**
   * El promotor confirma que tiene permiso de usar la imagen. Obligatorio para las opciones sin licencia
   * abierta (Deezer, Apple Music): esas nunca se aplican sin esta confirmación.
   */
  confirmRights?: boolean;
  /** Rehacer con la misma imagen y la misma interpretación (cambió la fecha, el recinto o el punto focal). */
  reuse?: boolean;
  /** Un punto focal nuevo (0 a 1) puesto por el promotor. */
  focal?: { x: number; y: number };
  /** El promotor lo pidió: se rehace aunque la imagen sea suya. */
  force?: boolean;
};

export type BuildResult = { artwork: Artwork | null; notes: string[] };

type EventRow = NonNullable<Awaited<ReturnType<EventArtService['loadEvent']>>>;

export function isOurs(
  image: string | null | undefined,
  meta: Record<string, unknown>,
  hasArtwork: boolean
) {
  if (!image) return true;
  // Un enlace de fuera, o su copia, siempre lo puso el promotor.
  if (isExternalImage(image) || isPromoterCopy(image)) return false;
  if (hasArtwork || meta.aiArt) return true;
  return image.startsWith(ART_URL_PREFIX) || image.startsWith('/media/posters/');
}

export function decodeUpload(upload: ArtUpload | undefined | null): Buffer | null {
  if (!upload?.data) return null;
  if (!/^image\/(jpeg|png|webp)$/.test(upload.mediaType ?? '')) return null;
  const buf = Buffer.from(upload.data.replace(/^data:[^,]*,/, ''), 'base64');
  return buf.length > 0 && buf.length <= MAX_UPLOAD_BYTES ? buf : null;
}

function candidateView(c: ArtCandidate): ArtCandidateView {
  return {
    id: c.id,
    kind: c.source,
    label: c.sourceLabel,
    matchedName: c.matchedName,
    confidence: c.verdict,
    previewUrl: c.imageUrl,
    width: c.width,
    height: c.height,
    author: c.author,
    license: c.license,
    credit: c.credit,
    ambiguous: c.ambiguous || undefined,
    permission: hasOpenLicense(c) ? 'abierta' : 'sin-confirmar',
  };
}

/** Mueve la caja entera `dx`, `dy` sin sacarla de la imagen. */
function shiftBox(box: Box | null, dx: number, dy: number): Box | null {
  if (!box) return null;
  const x = Math.min(1 - box.w, Math.max(0, box.x + dx));
  const y = Math.min(1 - box.h, Math.max(0, box.y + dy));
  return { ...box, x, y };
}

/**
 * Arte de eventos y artistas: busca la imagen (cartel del promotor > licencia abierta > perfil oficial),
 * la interpreta, arma los formatos de cada pantalla y lo guarda. Nada de esto debe tumbar el alta de un
 * evento: los errores quedan en `notes` y el evento sigue con el arte que tenía.
 */
@Injectable()
export class EventArtService {
  private readonly logger = new Logger(EventArtService.name);
  private readonly search = new ArtSearch();
  private readonly candidates = new TtlCache<ArtCandidate>(30 * 60 * 1000, 400);
  private readonly running = new Map<string, Promise<unknown>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private externalImages: Promise<void> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly vision: ArtVision
  ) {}

  // -------------------------------------------------------------------------------------------------------
  // Eventos

  async loadEvent(orgId: string, eventId: string) {
    return this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: {
        id: true,
        title: true,
        startsAt: true,
        timezone: true,
        category: true,
        image: true,
        metadata: true,
        artwork: true,
        venue: { select: { name: true, city: true, timezone: true } },
        artists: {
          orderBy: { sortOrder: 'asc' },
          select: { role: true, artist: { select: { name: true } } },
        },
      },
    });
  }

  private posterInfo(event: EventRow): PosterInfo {
    const headliner = event.artists.find((a) => a.role === 'HEADLINER')?.artist.name;
    return {
      title: event.title,
      headliner,
      support: event.artists.filter((a) => a.role !== 'HEADLINER').map((a) => a.artist.name),
      startsAt: event.startsAt,
      timeZone: eventTimeZone(event),
      venueName: event.venue?.name ?? '',
      city: event.venue?.city ?? '',
      category: event.category,
      brand: 'Black Ticket',
    };
  }

  /** Busca opciones para el panel («Buscar otra»): no aplica nada, deja las candidatas 30 minutos. */
  async searchForEvent(
    orgId: string,
    eventId: string,
    name?: string
  ): Promise<(ArtSearchResult & { views: ArtCandidateView[] }) | null> {
    const event = await this.loadEvent(orgId, eventId);
    if (!event) return null;
    const result = await this.findCandidates(event, name);
    const all = [...(result.auto ? [result.auto] : []), ...result.offered];
    for (const c of all) this.candidates.set(c.id, c);
    return { ...result, views: all.map(candidateView) };
  }

  /**
   * Opciones de foto para un evento que todavía no existe (la pantalla «Crear evento»): busca con el título, el
   * artista principal y la categoría del borrador. No guarda nada; deja las candidatas 30 minutos para aplicarlas
   * después con `apply` sobre el evento ya creado.
   */
  async searchForDraft(input: {
    title: string;
    headliner?: string;
    category?: string;
    name?: string;
  }): Promise<ArtSearchResult & { views: ArtCandidateView[] }> {
    const headliner = input.headliner?.trim().slice(0, 80);
    const draft = {
      id: 'borrador',
      title: input.title.trim().slice(0, 160),
      startsAt: new Date(),
      timezone: MEXICO,
      category: (input.category ?? 'OTHER') as EventRow['category'],
      image: null,
      metadata: null,
      artwork: null,
      venue: null,
      artists: headliner ? [{ role: 'HEADLINER', artist: { name: headliner } }] : [],
    } as unknown as EventRow;
    const result = await this.findCandidates(draft, input.name);
    const all = [...(result.auto ? [result.auto] : []), ...result.offered];
    for (const c of all) this.candidates.set(c.id, c);
    return { ...result, views: all.map(candidateView) };
  }

  private async findCandidates(event: EventRow, typedName?: string): Promise<ArtSearchResult> {
    const headliner = event.artists.find((a) => a.role === 'HEADLINER')?.artist.name;
    const kind = subjectKindOf(event.category);
    const merged: ArtSearchResult = { auto: null, eligible: [], offered: [], notes: [] };
    // «Buscar otra» con un nombre escrito por el promotor: se busca ese y no el del evento.
    const typed = typedName?.replace(/\s+/g, ' ').trim().slice(0, 80);
    // Un partido («A vs B»): la foto de uno de los dos no es la del evento; escenario con los dos nombres.
    if (!typed && isVersusTitle(event.title)) {
      merged.notes.push(
        'Partido (A vs B): no se busca foto; arte de escenario con los dos nombres.'
      );
      return merged;
    }
    const names =
      typed && typed.length >= 2
        ? [typed]
        : searchNamesFor({ headliner, title: event.title }).slice(0, 2);
    for (const name of names) {
      const r = await this.search.find({ name, kind, minSide: MIN_SIDE });
      merged.notes.push(...r.notes);
      if (!merged.auto && r.auto) {
        merged.auto = r.auto;
        merged.eligible = r.eligible ?? [r.auto];
      }
      for (const c of r.offered)
        if (!merged.offered.some((o) => o.id === c.id)) merged.offered.push(c);
      if (merged.auto) break;
    }
    return merged;
  }

  /**
   * Hace (o rehace) el arte de un evento y lo guarda. Una sola corrida a la vez por evento: si llegan dos
   * pedidos seguidos (crear y luego editar), el segundo espera al primero y ve su resultado.
   */
  async buildForEvent(
    orgId: string,
    eventId: string,
    options: BuildOptions = {}
  ): Promise<BuildResult> {
    const key = `event:${eventId}`;
    const previous = this.running.get(key) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(() => this.buildEventNow(orgId, eventId, options));
    this.running.set(key, run);
    try {
      return await run;
    } finally {
      if (this.running.get(key) === run) this.running.delete(key);
    }
  }

  /**
   * En segundo plano: no bloquea al que crea o edita el evento y nunca lanza. Varios pedidos seguidos del
   * mismo evento (crear, poner artistas, editar) se juntan en uno, 2.5 s después del último.
   */
  queueEvent(orgId: string, eventId: string, options: BuildOptions = {}): void {
    clearTimeout(this.timers.get(eventId));
    const timer = setTimeout(() => {
      this.timers.delete(eventId);
      this.buildForEvent(orgId, eventId, options).catch((error) =>
        this.logger.warn(`Arte del evento ${eventId}: ${(error as Error).message}`)
      );
    }, 2500);
    timer.unref?.();
    this.timers.set(eventId, timer);
  }

  /**
   * Trae a `/media` las imágenes del evento que apuntan a otro sitio. En segundo plano: guardar el evento no espera ni
   * falla por un servidor ajeno; si no se puede traer, el enlace se queda como estaba. De una en una en todo el
   * servidor: una serie de 50 fechas no baja ni decodifica 50 fotos a la vez.
   */
  queueExternalImages(orgId: string, eventId: string): void {
    this.externalImages = this.externalImages
      .then(() => this.copyExternalImages(orgId, eventId))
      .then(() => undefined)
      .catch((error) =>
        this.logger.warn(`Imagen externa del evento ${eventId}: ${(error as Error).message}`)
      );
  }

  async copyExternalImages(orgId: string, eventId: string): Promise<number> {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { image: true, bannerImage: true },
    });
    let copied = 0;
    for (const field of ['image', 'bannerImage'] as const) {
      const url = event?.[field];
      if (!url || !isExternalImage(url)) continue;
      try {
        const local = await copyExternalImage(url);
        // Solo si sigue siendo la misma: mientras bajaba pudieron poner otra.
        const saved = await this.prisma.event.updateMany({
          where: { id: eventId, organizationId: orgId, [field]: url },
          data: { [field]: local },
        });
        copied += saved.count;
      } catch (error) {
        this.logger.warn(
          `Imagen externa del evento ${eventId} (${field}) sin copiar: ${(error as Error).message}`
        );
      }
    }
    return copied;
  }

  /** Lo que decide qué imagen se busca; si no cambia entre dos corridas, la imagen y su lectura se conservan. */
  private keyOf(event: EventRow): string {
    const headliner = event.artists.find((a) => a.role === 'HEADLINER')?.artist.name;
    const names = searchNamesFor({ headliner, title: event.title }).join('|').toLowerCase();
    return createHash('sha1').update(`${names}#${event.category}`).digest('hex').slice(0, 12);
  }

  private async buildEventNow(
    orgId: string,
    eventId: string,
    options: BuildOptions
  ): Promise<BuildResult> {
    const notes: string[] = [];
    try {
      const event = await this.loadEvent(orgId, eventId);
      if (!event) return { artwork: null, notes: ['No se encontró el evento para hacer su arte.'] };
      const meta = (event.metadata ?? {}) as Record<string, unknown>;
      const current = (event.artwork as unknown as Artwork | null) ?? null;
      const explicit = Boolean(options.upload || options.candidateId);
      const ours = isOurs(event.image, meta, Boolean(current));
      // La imagen que puso el promotor por su cuenta no se pisa sola; con «Rehacer» o al elegir otra, sí.
      if (!ours && !explicit && !options.force) return { artwork: null, notes };

      const inputKey = this.keyOf(event);
      // Un pedido automático (alta, edición) con los mismos nombres de antes solo vuelve a dibujar.
      const auto = !explicit && !options.force && !options.reuse;
      const effective: BuildOptions =
        auto && current && current.inputKey === inputKey ? { ...options, reuse: true } : options;
      const resolved = await this.resolveSource(event, current, effective, notes);
      const info = this.posterInfo(event);
      const artwork = await buildArtSet({
        ownerId: event.id,
        source: resolved.source,
        sourceInfo: resolved.sourceInfo,
        analysis: resolved.vision.analysis,
        focal: resolved.vision.focal,
        info,
        palette: resolved.reused ? current?.palette : undefined,
        offered: resolved.offered,
        inputKey,
      });

      // Dibujar tarda: se relee para no pisar lo que se haya editado mientras tanto.
      const latest = await this.prisma.event.findUnique({
        where: { id: event.id },
        select: { metadata: true },
      });
      const legacy = legacyImages(artwork);
      const from =
        artwork.source.kind === 'tipografia'
          ? 'tipografia'
          : artwork.source.kind === 'promotor' && artwork.analysis.hasText
            ? 'cartel'
            : 'foto';
      await this.prisma.event.update({
        where: { id: event.id },
        data: {
          artwork: artwork as unknown as Prisma.InputJsonValue,
          image: legacy.image,
          bannerImage: legacy.bannerImage,
          metadata: {
            ...((latest?.metadata ?? meta) as Record<string, unknown>),
            posterAspect: '3/4',
            aiArt: { from, at: new Date().toISOString() },
          } as Prisma.InputJsonValue,
        },
      });
      return { artwork, notes };
    } catch (error) {
      this.logger.warn(`Arte del evento ${eventId}: ${(error as Error).message}`);
      notes.push(
        error instanceof BadRequestException
          ? error.message
          : error instanceof ImageRejected
            ? `La imagen no sirvió: ${error.message}.`
            : 'No se pudo generar el arte del evento; puedes subirlo después.'
      );
      return { artwork: null, notes };
    }
  }

  /** De dónde sale la imagen: lo subido, la opción elegida, la guardada, la mejor de la búsqueda o el respaldo. */
  private async resolveSource(
    event: EventRow,
    current: Artwork | null,
    options: BuildOptions,
    notes: string[]
  ): Promise<{
    source: SourceImage;
    sourceInfo: ArtSourceInfo;
    vision: ArtVisionResult;
    offered?: ArtCandidateView[];
    reused: boolean;
  }> {
    const title = event.title;
    const analyze = (source: SourceImage) =>
      this.vision.analyze(source, { title, category: event.category });

    // 1. Lo que subió el promotor.
    if (options.upload) {
      const source = await normalizeSource(options.upload, { minSide: 300 });
      return {
        source,
        sourceInfo: {
          kind: 'promotor',
          label: 'Cartel o foto del promotor',
          confidence: 'subida',
          permission: 'propia',
          attributionRequired: false,
          credit: '',
          width: source.width,
          height: source.height,
          at: new Date().toISOString(),
        },
        vision: await analyze(source),
        reused: false,
      };
    }

    // 2. Una opción de la búsqueda.
    if (options.candidateId) {
      const candidate = this.candidates.get(options.candidateId);
      if (!candidate) throw new Error('Esa opción ya venció; busca de nuevo.');
      if (!hasOpenLicense(candidate) && !options.confirmRights) {
        throw new BadRequestException(
          'Falta confirmar el permiso: esta imagen no trae licencia abierta; confirma que tienes permiso de usarla (confirmRights).'
        );
      }
      const source = await this.download(candidate);
      return {
        source,
        sourceInfo: this.infoOf(
          candidate,
          source,
          hasOpenLicense(candidate) ? 'abierta' : 'promotor-confirma'
        ),
        vision: await analyze(source),
        offered: current?.offered,
        reused: false,
      };
    }

    // 3. La misma imagen de antes (cambió la fecha, el recinto o el punto focal).
    const stored = current ? await readSource(current.id) : null;
    const keepPromoter = current?.source.kind === 'promotor' && Boolean(stored);
    if (stored && current && (options.reuse || keepPromoter)) {
      const source = await normalizeSource(stored, { minSide: 100 });
      let focal: ArtFocal = current.focal;
      if (options.focal) {
        const dx = options.focal.x - focal.x;
        const dy = options.focal.y - focal.y;
        focal = {
          x: options.focal.x,
          y: options.focal.y,
          face: shiftBox(focal.face, dx, dy),
          subject: shiftBox(focal.subject, dx, dy),
          by: 'promotor',
        };
      }
      return {
        source,
        sourceInfo: current.source,
        vision: { analysis: current.analysis, focal },
        offered: current.offered,
        reused: true,
      };
    }

    // 4. Lo mejor que haya en internet CON LICENCIA ABIERTA (lo demás solo se ofrece, nunca se elige solo).
    const found = await this.findCandidates(event);
    notes.push(...found.notes.filter((n) => /error|falló|tiempo/i.test(n)));
    const offered = [...found.offered];
    if (found.auto) {
      try {
        const chosen = await this.chooseByQuality(
          found.eligible.length ? found.eligible : [found.auto]
        );
        const c = chosen.candidate;
        for (const o of [c, ...found.eligible.filter((e) => e !== c), ...offered]) {
          this.candidates.set(o.id, o);
        }
        // Las otras con permiso y lo que solo se ofrece (sin repetir las que ya están en la primera lista).
        const rest = found.eligible.filter((e) => e !== c);
        const others = offered.filter((o) => !found.eligible.includes(o));
        return {
          source: chosen.source,
          sourceInfo: { ...this.infoOf(c, chosen.source, 'abierta'), quality: chosen.quality },
          vision: await analyze(chosen.source),
          offered: [...rest, ...others].slice(0, 8).map(candidateView),
          reused: false,
        };
      } catch (error) {
        notes.push(`No se pudo usar ${found.auto.sourceLabel}: ${(error as Error).message}`);
      }
    }
    for (const o of offered) this.candidates.set(o.id, o);

    // 5. Nada seguro: fondo de la marca con la tipografía del evento (y las opciones, por si el promotor elige).
    const fb = await fallbackArt(event.category, {
      text: event.title,
      seed: `${event.id}|${event.title}`,
    });
    return {
      source: fb.source,
      sourceInfo: {
        kind: 'tipografia',
        label: 'Fondo de la marca con la tipografía del evento',
        confidence: 'ninguna',
        permission: 'ninguna',
        attributionRequired: false,
        credit: '',
        width: fb.source.width,
        height: fb.source.height,
        at: new Date().toISOString(),
      },
      vision: { analysis: fb.analysis, focal: fb.focal },
      offered: offered.slice(0, 8).map(candidateView),
      reused: false,
    };
  }

  private async download(candidate: ArtCandidate): Promise<SourceImage> {
    const { buffer } = await safeGetImage(candidate.imageUrl);
    return normalizeSource(buffer, { minSide: MIN_SIDE });
  }

  /**
   * Entre las imágenes con permiso claro, la que mejor se va a ver. La primera de la lista (la que manda por
   * orden de fuente) solo cede su lugar si otra gana por un margen claro. Descarga a lo más cuatro, una a la
   * vez (cuida la memoria); si una no baja o no sirve, se sigue con las demás.
   */
  private async chooseByQuality(
    eligible: ArtCandidate[]
  ): Promise<{ candidate: ArtCandidate; source: SourceImage; quality: ArtQuality | undefined }> {
    const measured: { candidate: ArtCandidate; source: SourceImage; quality: ArtQuality }[] = [];
    let firstError: Error | null = null;
    for (const candidate of eligible.slice(0, 4)) {
      try {
        const source = await this.download(candidate);
        measured.push({ candidate, source, quality: await measureQuality(source) });
      } catch (error) {
        firstError ??= error as Error;
        this.logger.warn(`Candidata ${candidate.id} descartada: ${(error as Error).message}`);
      }
      if (eligible.length === 1) break;
    }
    if (measured.length === 0) throw firstError ?? new Error('ninguna imagen sirvió');
    // Con una sola candidata no hay nada que comparar: no se guarda una calificación sin sentido.
    if (measured.length === 1) return { ...measured[0], quality: undefined };
    return measured[pickBest(measured)];
  }

  private infoOf(
    candidate: ArtCandidate,
    source: SourceImage,
    permission: ArtSourceInfo['permission']
  ): ArtSourceInfo {
    return {
      kind: candidate.source,
      label: candidate.sourceLabel,
      matchedName: candidate.matchedName,
      confidence: candidate.verdict,
      permission,
      author: candidate.author,
      license: candidate.license,
      licenseUrl: candidate.licenseUrl,
      pageUrl: candidate.pageUrl,
      attributionRequired: candidate.attributionRequired,
      credit: candidate.credit,
      width: source.width,
      height: source.height,
      at: new Date().toISOString(),
    };
  }

  /** Mover el punto focal: se rehace con la misma imagen, sin buscar ni llamar a la IA. */
  async setFocal(
    orgId: string,
    eventId: string,
    focal: { x: number; y: number }
  ): Promise<BuildResult> {
    const x = Math.min(1, Math.max(0, Number(focal.x)));
    const y = Math.min(1, Math.max(0, Number(focal.y)));
    if (!Number.isFinite(x) || !Number.isFinite(y))
      return { artwork: null, notes: ['Punto focal inválido.'] };
    return this.buildForEvent(orgId, eventId, { reuse: true, focal: { x, y }, force: true });
  }

  async artworkOf(orgId: string, eventId: string): Promise<Artwork | null | undefined> {
    const row = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { artwork: true },
    });
    if (!row) return undefined;
    return (row.artwork as unknown as Artwork | null) ?? null;
  }

  // -------------------------------------------------------------------------------------------------------
  // Artistas: solo formatos limpios (no tienen fecha ni recinto)

  async buildForArtist(orgId: string, artistId: string, force = false): Promise<BuildResult> {
    const notes: string[] = [];
    try {
      const artist = await this.prisma.artist.findFirst({
        where: { id: artistId, organizationId: orgId },
        select: { id: true, name: true, image: true, genre: true, artwork: true },
      });
      if (!artist) return { artwork: null, notes: ['No se encontró el artista.'] };
      const ours =
        !isPromoterCopy(artist.image) &&
        (!artist.image || artist.image.startsWith(ART_URL_PREFIX) || Boolean(artist.artwork));
      if (!ours && !force) return { artwork: null, notes };
      const kind = /com[eé]dia|stand/i.test(artist.genre ?? '') ? 'comedia' : 'musica';
      const result = await this.search.find({ name: artist.name, kind, minSide: MIN_SIDE });
      if (!result.auto) return { artwork: null, notes };
      const source = await this.download(result.auto);
      const vision = await this.vision.analyze(source, { title: artist.name });
      const artwork = await buildArtSet({
        ownerId: artist.id,
        source,
        sourceInfo: this.infoOf(result.auto, source, 'abierta'),
        analysis: vision.analysis,
        focal: vision.focal,
        info: null,
        offered: result.offered.slice(0, 6).map(candidateView),
      });
      await this.prisma.artist.update({
        where: { id: artist.id },
        data: {
          artwork: artwork as unknown as Prisma.InputJsonValue,
          image: artwork.variants.icon.clean.jpg,
        },
      });
      return { artwork, notes };
    } catch (error) {
      this.logger.warn(`Arte del artista ${artistId}: ${(error as Error).message}`);
      return { artwork: null, notes: ['No se pudo generar el arte del artista.'] };
    }
  }

  queueArtist(orgId: string, artistId: string): void {
    setImmediate(() => {
      this.buildForArtist(orgId, artistId).catch((error) =>
        this.logger.warn(`Arte del artista ${artistId}: ${(error as Error).message}`)
      );
    });
  }
}
