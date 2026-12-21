import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventArtistRole, EventStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { EventArtService } from '../event-art/event-art.service';
import { FREE_CAST_KINDS, castKey } from '../../common/event-dates';

type ArtistInput = {
  name?: string;
  bio?: string | null;
  image?: string | null;
  genre?: string | null;
  website?: string | null;
  instagram?: string | null;
  spotify?: string | null;
};

/** Slug legible para la URL pública (/artistas/<slug>): sin acentos ni símbolos. */
export function artistSlugBase(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 60) || 'artista'
  );
}

function optionalText(value: unknown, field: string, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${field} no es texto`);
  const text = value.trim();
  if (text.length > max) throw new BadRequestException(`${field} cabe en ${max} caracteres`);
  return text || null;
}

function optionalUrl(value: unknown, field: string): string | null | undefined {
  const text = optionalText(value, field, 300);
  if (!text) return text;
  if (!/^https?:\/\//i.test(text) && !text.startsWith('/')) {
    throw new BadRequestException(`${field} debe empezar con https://`);
  }
  return text;
}

/** Valida lo que llega del admin. `partial` = edición. */
export function readArtistInput(body: Record<string, unknown>, partial: boolean): ArtistInput {
  const out: ArtistInput = {};
  if (body.name !== undefined || !partial) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80) {
      throw new BadRequestException('El nombre del artista va de 2 a 80 caracteres.');
    }
    out.name = name;
  }
  const bio = optionalText(body.bio, 'La biografía', 2000);
  if (bio !== undefined) out.bio = bio;
  const genre = optionalText(body.genre, 'El género', 40);
  if (genre !== undefined) out.genre = genre;
  const image = optionalUrl(body.image, 'La imagen');
  if (image !== undefined) out.image = image;
  const website = optionalUrl(body.website, 'El sitio');
  if (website !== undefined) out.website = website;
  const spotify = optionalUrl(body.spotify, 'Spotify');
  if (spotify !== undefined) out.spotify = spotify;
  // Instagram: se acepta «@usuario» o el enlace completo; se guarda el enlace.
  const ig = optionalText(body.instagram, 'Instagram', 300);
  if (ig !== undefined) {
    if (ig && /^@?[A-Za-z0-9._]{1,30}$/.test(ig))
      out.instagram = `https://instagram.com/${ig.replace(/^@/, '')}`;
    else out.instagram = ig ? (optionalUrl(ig, 'Instagram') ?? null) : null;
  }
  return out;
}

function readRole(value: unknown): EventArtistRole {
  if (value === undefined || value === null || value === '') return EventArtistRole.HEADLINER;
  if (value === EventArtistRole.HEADLINER || value === EventArtistRole.SUPPORT) return value;
  throw new BadRequestException('El papel del artista es HEADLINER (estelar) o SUPPORT (abridor).');
}

/**
 * Artistas de la organización y quién se presenta en cada evento. La página pública vive en
 * discovery; aquí solo se escribe, siempre con la organización del token.
 */
@Injectable()
export class ArtistsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    // Arte automático en segundo plano; opcional para no tocar las pruebas que arman el servicio a mano.
    @Optional() private art?: EventArtService
  ) {}

  private requireOrg(orgId: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
  }

  async list(orgId: string, q?: string) {
    this.requireOrg(orgId);
    const now = new Date();
    const rows = await this.prisma.artist.findMany({
      where: {
        organizationId: orgId,
        ...(q?.trim() ? { name: { contains: q.trim(), mode: 'insensitive' as const } } : {}),
      },
      orderBy: { name: 'asc' },
      take: 500,
      include: {
        _count: { select: { events: true } },
        events: {
          where: { event: { startsAt: { gte: now }, status: { not: EventStatus.CANCELLED } } },
          select: { eventId: true },
        },
      },
    });
    return rows.map(({ _count, events, ...a }) => ({
      ...a,
      eventCount: _count.events,
      upcomingCount: events.length,
    }));
  }

  async create(orgId: string, body: Record<string, unknown>, actorId?: string) {
    this.requireOrg(orgId);
    const data = readArtistInput(body ?? {}, false);
    const slug = await this.freeSlug(artistSlugBase(data.name!));
    try {
      const created = await this.prisma.artist.create({
        data: { ...data, name: data.name!, slug, organizationId: orgId },
      });
      await this.audit.log({
        action: 'artist.created',
        entityType: 'Artist',
        entityId: created.id,
        organizationId: orgId,
        userId: actorId,
        metadata: { name: created.name, slug },
      });
      this.art?.queueArtist(orgId, created.id);
      return created;
    } catch (e) {
      throw this.duplicate(e) ?? e;
    }
  }

  async update(orgId: string, id: string, body: Record<string, unknown>, actorId?: string) {
    this.requireOrg(orgId);
    const current = await this.prisma.artist.findFirst({ where: { id, organizationId: orgId } });
    if (!current) throw new NotFoundException('Artista no encontrado');
    // El slug no cambia al renombrar: los enlaces ya compartidos siguen sirviendo.
    const data = readArtistInput(body ?? {}, true);
    try {
      const updated = await this.prisma.artist.update({ where: { id }, data });
      await this.audit.log({
        action: 'artist.updated',
        entityType: 'Artist',
        entityId: id,
        organizationId: orgId,
        userId: actorId,
        metadata: { patch: data } as Record<string, unknown>,
      });
      if (data.name !== undefined && data.name !== current.name) this.refreshArt(orgId, id);
      return updated;
    } catch (e) {
      throw this.duplicate(e) ?? e;
    }
  }

  async remove(orgId: string, id: string, actorId?: string) {
    this.requireOrg(orgId);
    const current = await this.prisma.artist.findFirst({
      where: { id, organizationId: orgId },
      include: { _count: { select: { events: true } } },
    });
    if (!current) throw new NotFoundException('Artista no encontrado');
    if (current._count.events > 0) {
      throw new ConflictException(
        `${current.name} está en ${current._count.events} evento(s). Quítalo de ellos antes de borrarlo.`
      );
    }
    await this.prisma.artist.delete({ where: { id } });
    await this.audit.log({
      action: 'artist.deleted',
      entityType: 'Artist',
      entityId: id,
      organizationId: orgId,
      userId: actorId,
      metadata: { name: current.name },
    });
    return { deleted: true };
  }

  async eventArtists(eventId: string, orgId: string) {
    await this.ownedEvent(eventId, orgId);
    return this.prisma.eventArtist.findMany({
      where: { eventId },
      orderBy: { sortOrder: 'asc' },
      include: { artist: { select: { id: true, name: true, slug: true, image: true } } },
    });
  }

  /** Reemplaza la lista completa: el orden del arreglo es el orden en cartel. */
  async setEventArtists(
    eventId: string,
    orgId: string,
    list: { artistId: string; role?: string }[],
    actorId?: string
  ) {
    const event = await this.ownedEvent(eventId, orgId);
    if (!Array.isArray(list) || list.length > 30) {
      throw new BadRequestException('Manda de 0 a 30 artistas.');
    }
    const ids = list.map((x) => x?.artistId);
    if (ids.some((id) => typeof id !== 'string' || !id)) {
      throw new BadRequestException('Cada artista necesita su id.');
    }
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Un artista está repetido.');
    const owned = await this.prisma.artist.count({
      where: { id: { in: ids }, organizationId: orgId },
    });
    if (owned !== ids.length) throw new BadRequestException('Un artista no es de tu organización.');
    const rows = list.map((x, i) => ({
      eventId,
      artistId: x.artistId,
      role: readRole(x.role),
      sortOrder: i,
    }));
    await this.assertSameCast(event, rows);
    await this.prisma.$transaction([
      this.prisma.eventArtist.deleteMany({ where: { eventId } }),
      ...(rows.length ? [this.prisma.eventArtist.createMany({ data: rows })] : []),
    ]);
    await this.audit.log({
      action: 'event.artists_set',
      entityType: 'Event',
      entityId: eventId,
      organizationId: orgId,
      userId: actorId,
      metadata: { artists: rows.map((r) => ({ artistId: r.artistId, role: r.role })) },
    });
    // Cambió el cartel del evento: su arte busca al estelar nuevo.
    this.art?.queueEvent(orgId, eventId);
    return this.eventArtists(eventId, orgId);
  }

  /** El artista cambió de nombre: su arte y el de sus próximos eventos se vuelven a buscar (en segundo plano). */
  private refreshArt(orgId: string, artistId: string) {
    if (!this.art) return;
    this.art.queueArtist(orgId, artistId);
    void this.prisma.eventArtist
      .findMany({
        where: { artistId, event: { organizationId: orgId, startsAt: { gte: new Date() } } },
        select: { eventId: true },
        take: 30,
      })
      .then((rows) => rows.forEach((r) => this.art?.queueEvent(orgId, r.eventId)))
      .catch(() => undefined);
  }

  private async ownedEvent(eventId: string, orgId: string) {
    this.requireOrg(orgId);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { id: true, seriesId: true },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    return event;
  }

  /**
   * Las fechas de un mismo evento comparten estelares: «Lucero y Mijares» no es una fecha de
   * «Mijares». Los abridores sí cambian por fecha, y en festivales y temporadas cada día va libre.
   */
  private async assertSameCast(
    event: { id: string; seriesId: string | null },
    rows: { artistId: string; role: EventArtistRole }[]
  ) {
    const wanted = castKey(rows);
    if (!event.seriesId || !wanted) return;
    const siblings = await this.prisma.event.findMany({
      where: {
        seriesId: event.seriesId,
        id: { not: event.id },
        series: { kind: { notIn: [...FREE_CAST_KINDS] } },
      },
      select: { artists: { select: { artistId: true, role: true } } },
    });
    if (siblings.some((s) => castKey(s.artists) && castKey(s.artists) !== wanted)) {
      throw new ConflictException(
        'Las otras fechas de este evento tienen otros estelares, y otro cartel cuenta como otro evento. Separa primero esta fecha.'
      );
    }
  }

  private async freeSlug(base: string): Promise<string> {
    for (let n = 1; n < 50; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const taken = await this.prisma.artist.findUnique({ where: { slug }, select: { id: true } });
      if (!taken) return slug;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  private duplicate(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException('Ya tienes un artista con ese nombre.');
    }
    return null;
  }
}
