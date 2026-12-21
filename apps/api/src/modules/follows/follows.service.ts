import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventStatus } from '@prisma/client';
import { isPublicCatalogEvent } from '../../common/event-visibility';
import { PrismaService } from '../prisma/prisma.service';

export const FOLLOW_KINDS = ['ARTIST', 'VENUE', 'ORGANIZER'] as const;
export type FollowKind = (typeof FOLLOW_KINDS)[number];
/** Tope por cuenta: de sobra para una persona, acota el abuso. */
export const FOLLOWS_LIMIT = 300;
const UPCOMING_LIMIT = 40;

export function parseFollowKind(raw: unknown): FollowKind {
  const k = String(raw ?? '')
    .trim()
    .toUpperCase();
  const alias: Record<string, FollowKind> = {
    ARTIST: 'ARTIST',
    ARTISTA: 'ARTIST',
    VENUE: 'VENUE',
    RECINTO: 'VENUE',
    ORGANIZER: 'ORGANIZER',
    ORGANIZADOR: 'ORGANIZER',
  };
  const kind = alias[k];
  if (!kind) throw new BadRequestException('Solo se siguen artistas, recintos u organizadores.');
  return kind;
}

/**
 * Seguir artistas, recintos y organizadores (Adam, 20-12-2026: boletera premium).
 * Solo se sigue lo que tiene página pública; al listar se ignora lo que ya no existe.
 */
@Injectable()
export class FollowsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.follow.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: FOLLOWS_LIMIT,
      select: { kind: true, targetId: true, createdAt: true },
    });
    const ids = (kind: FollowKind) => rows.filter((r) => r.kind === kind).map((r) => r.targetId);
    const [artists, venues, orgs] = await Promise.all([
      ids('ARTIST').length
        ? this.prisma.artist.findMany({
            where: { id: { in: ids('ARTIST') } },
            select: { id: true, name: true, slug: true, image: true },
          })
        : [],
      ids('VENUE').length
        ? this.prisma.venue.findMany({
            where: { id: { in: ids('VENUE') } },
            select: { id: true, name: true, slug: true, city: true },
          })
        : [],
      ids('ORGANIZER').length
        ? this.prisma.organization.findMany({
            where: { id: { in: ids('ORGANIZER') } },
            select: { id: true, name: true, slug: true },
          })
        : [],
    ]);
    const target = new Map<string, Record<string, unknown>>();
    for (const a of artists) target.set(`ARTIST:${a.id}`, a);
    for (const v of venues) target.set(`VENUE:${v.id}`, v);
    for (const o of orgs) target.set(`ORGANIZER:${o.id}`, o);
    return {
      items: rows
        .map((r) => ({ r, t: target.get(`${r.kind}:${r.targetId}`) }))
        .filter(({ t }) => !!t)
        .map(({ r, t }) => ({
          kind: r.kind,
          targetId: r.targetId,
          followedAt: r.createdAt,
          target: t,
        })),
    };
  }

  async follow(userId: string, rawKind: unknown, targetId: string) {
    const kind = parseFollowKind(rawKind);
    await this.assertTarget(kind, targetId);
    const count = await this.prisma.follow.count({ where: { userId } });
    if (count >= FOLLOWS_LIMIT) {
      const exists = await this.prisma.follow.findUnique({
        where: { userId_kind_targetId: { userId, kind, targetId } },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Sigues a demasiados. Deja de seguir a alguno.');
    }
    await this.prisma.follow.upsert({
      where: { userId_kind_targetId: { userId, kind, targetId } },
      create: { userId, kind, targetId },
      update: {},
    });
    const followers = await this.prisma.follow.count({ where: { kind, targetId } });
    return { ok: true, kind, targetId, following: true, followers };
  }

  async unfollow(userId: string, rawKind: unknown, targetId: string) {
    const kind = parseFollowKind(rawKind);
    await this.prisma.follow.deleteMany({ where: { userId, kind, targetId } });
    return { ok: true, kind, targetId, following: false };
  }

  /** Para pintar el botón «Seguir» en la ficha del artista o del recinto. */
  async status(userId: string, rawKind: unknown, targetId: string) {
    const kind = parseFollowKind(rawKind);
    const [mine, followers] = await Promise.all([
      this.prisma.follow.findUnique({
        where: { userId_kind_targetId: { userId, kind, targetId } },
        select: { id: true },
      }),
      this.prisma.follow.count({ where: { kind, targetId } }),
    ]);
    return { kind, targetId, following: !!mine, followers };
  }

  /** «De quienes sigues»: próximas fechas públicas de lo que sigue la cuenta. */
  async upcoming(userId: string, now = new Date()) {
    const rows = await this.prisma.follow.findMany({
      where: { userId },
      select: { kind: true, targetId: true },
      take: FOLLOWS_LIMIT,
    });
    if (!rows.length) return { items: [] };
    const of = (kind: FollowKind) => rows.filter((r) => r.kind === kind).map((r) => r.targetId);
    const or: Record<string, unknown>[] = [];
    if (of('ARTIST').length) or.push({ artists: { some: { artistId: { in: of('ARTIST') } } } });
    if (of('VENUE').length) or.push({ venueId: { in: of('VENUE') } });
    if (of('ORGANIZER').length) or.push({ organizationId: { in: of('ORGANIZER') } });
    const events = await this.prisma.event.findMany({
      where: {
        OR: or,
        status: { notIn: [EventStatus.DRAFT, EventStatus.CANCELLED] },
        startsAt: { gte: now },
      },
      orderBy: { startsAt: 'asc' },
      take: UPCOMING_LIMIT * 2,
      select: {
        id: true,
        slug: true,
        title: true,
        image: true,
        startsAt: true,
        timezone: true,
        status: true,
        metadata: true,
        venueId: true,
        organizationId: true,
        venue: { select: { name: true, city: true } },
        artists: { select: { artistId: true, artist: { select: { name: true } } } },
      },
    });
    const followed = new Set(rows.map((r) => `${r.kind}:${r.targetId}`));
    return {
      items: events
        .filter((e) => isPublicCatalogEvent(e.metadata))
        .slice(0, UPCOMING_LIMIT)
        .map((e) => {
          const because =
            e.artists.find((a) => followed.has(`ARTIST:${a.artistId}`))?.artist.name ??
            (followed.has(`VENUE:${e.venueId}`) ? e.venue?.name : null) ??
            null;
          return {
            id: e.id,
            slug: e.slug,
            title: e.title,
            image: e.image,
            startsAt: e.startsAt,
            timezone: e.timezone,
            status: e.status,
            venue: e.venue?.name ?? null,
            city: e.venue?.city ?? null,
            /** «Porque sigues a …»; null cuando es por el organizador. */
            because,
          };
        }),
    };
  }

  private async assertTarget(kind: FollowKind, targetId: string) {
    if (!targetId || targetId.length > 64) throw new NotFoundException('No encontrado');
    const found =
      kind === 'ARTIST'
        ? await this.prisma.artist.findUnique({ where: { id: targetId }, select: { id: true } })
        : kind === 'VENUE'
          ? await this.prisma.venue.findUnique({ where: { id: targetId }, select: { id: true } })
          : await this.prisma.organization.findUnique({
              where: { id: targetId },
              select: { id: true },
            });
    if (!found) throw new NotFoundException('No encontrado');
  }
}
