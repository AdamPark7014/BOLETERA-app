import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventStatus, LayoutPublishStatus, Prisma, TicketStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import type { SeatMapData, SeatMapSection } from '@boletera/shared';
import { summarizeMap } from './layout-view';
import {
  generateLayoutTemplate,
  generateFromPlan,
  suggestTemplateFromPrompt,
  buildEgressReport,
  egressReportFilename,
  summarizeEgressReport,
  normalizeSeatMap,
  resolveGeometry,
  validateGeometry,
  type LayoutTemplateId,
  type EgressReport,
  type EgressReportSummaryRow,
} from '@boletera/venue-engine';
import { generateTicketCode } from '@boletera/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ChannelManagementService } from '../channel-management/channel-management.service';
import { AuditService } from '../../common/audit.service';
import { syncEventPriceRange } from '../../common/event-price-range';
import { ofertasPorNombre, precioDeSeccionNueva } from '../../common/precios-del-plano';
import { buildEgressPdfBuffer, egressPdfFilename } from './egress-pdf';
import { egressOverviewCsv, egressReportCsv } from './egress-csv';
import {
  SOBRA_CUPO,
  SOBRA_POR_CUPO,
  ajustarCupoDePie,
  cupoSacaDeLaVenta,
  type ZonaSobrante,
  generalesEnUso,
  eventoSinTerminar,
  assertPlanoConservaLoEnUso,
  butacasDeOtroPlano,
  lugaresEnUso,
  planoQuitaLugaresEnUso,
  quitarButacas,
  type LugarEnUso,
  BOLETO_SIN_DUENO,
  estadoDeBoleto,
} from './lugares-en-uso';
import { VenueAiInterpreter, type PlanImage, type VenueBrief } from './venue-ai';
import { planMapEdit, sanitizeTurns, sanitizeZones } from './map-edit.claude';

/**
 * Aforo de una zona de pie (sin butacas dibujadas): entero mayor que 0, o `undefined`. Una zona con butacas no lleva este dato:
 * manda el número de butacas. Aceptar solo lo que se puede vender evita que un 0 o un texto raro se cuele al plano.
 */
export function standingCapacity(value: unknown): number | undefined {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return undefined;
  const whole = Math.floor(n);
  return whole > 0 ? whole : undefined;
}

/** Lo que la zona no ha vendido. Apartar y bloquear no descuentan el disponible; cobrar sí. */
const SIN_VENDER: TicketStatus[] = [
  TicketStatus.AVAILABLE,
  TicketStatus.HELD,
  TicketStatus.BLOCKED,
];

/** Lo que un ajuste de cupo sacó o devolvió a la venta en una zona de pie de un evento. */
type CupoMovido = {
  eventId: string;
  evento: string;
  zona: string;
  nombre: string;
  cupo: number;
  sacados: number;
  devueltos: number;
};

/** Cupo escrito de cada zona de pie: el de su fila o, en planos viejos, el del mapa guardado. */
function cuposGuardados(
  sections: Array<{ id: string; slug: string; metadata: unknown }>,
  mapa: SeatMapData | null
) {
  const cupos = new Map<string, number>();
  for (const s of sections) {
    const fila = (s.metadata as { capacity?: unknown } | null)?.capacity;
    const guardada = mapa?.sections?.find((x) => x.id === s.id || (!!x.slug && x.slug === s.slug));
    const cupo = standingCapacity(fila) ?? standingCapacity(guardada?.capacity);
    if (cupo != null) cupos.set(s.slug, cupo);
  }
  return cupos;
}

/** Fila y número como quedan impresos en el boleto. */
function lugarImpreso(seat: { label: string; row?: { label: string } | null }) {
  const conGuion = seat.label.includes('-');
  return {
    row: seat.row?.label ?? (conGuion ? seat.label.split('-')[0] : 'GA'),
    seatNumber: conGuion ? seat.label.split('-').pop() : seat.label,
  };
}

@Injectable()
export class VenueLayoutService {
  private logger = new Logger(VenueLayoutService.name);

  constructor(
    private prisma: PrismaService,
    private channels: ChannelManagementService,
    private audit: AuditService,
    private venueAi: VenueAiInterpreter
  ) {}

  async getActiveLayout(venueId: string, organizationId: string) {
    const venue = await this.prisma.venue.findFirst({
      where: { id: venueId, organizationId },
      include: {
        layouts: {
          where: { isActive: true },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          include: {
            sections: {
              include: { seats: { include: { row: true } } },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });
    if (!venue) throw new NotFoundException('Venue not found');

    let layout = venue.layouts[0];
    if (!layout) {
      layout = await this.prisma.venueLayout.create({
        data: {
          venueId,
          name: 'Layout principal',
          mapData: { sections: [], viewport: { width: 800, height: 500 } },
        },
        include: {
          sections: {
            include: { seats: { include: { row: true } } },
            orderBy: { sortOrder: 'asc' as const },
          },
        },
      });
    }

    const mapData = this.layoutToMapData(layout);
    const sales = await this.getLayoutSalesLock(layout.id);
    return {
      venue: { id: venue.id, name: venue.name, slug: venue.slug },
      layout: {
        ...layout,
        mapData,
        publishStatus: layout.publishStatus,
        publishedAt: layout.publishedAt,
        reviewSubmittedAt: layout.reviewSubmittedAt,
        salesLocked: sales.locked,
        soldTicketCount: sales.soldCount,
        linkedEventCount: sales.eventCount,
      },
    };
  }

  /** Sold tickets on events that published this layout block destructive edits. */
  async getLayoutSalesLock(layoutId: string) {
    const eventMaps = await this.prisma.eventSeatMap.findMany({
      where: { layoutId },
      select: { eventId: true },
    });
    const eventIds = eventMaps.map((m) => m.eventId);
    if (!eventIds.length) {
      return { locked: false, soldCount: 0, eventCount: 0, eventIds: [] as string[] };
    }
    const soldCount = await this.prisma.ticket.count({
      where: {
        eventId: { in: eventIds },
        status: { in: [TicketStatus.SOLD, TicketStatus.USED, TicketStatus.TRANSFERRED] },
      },
    });
    return {
      locked: soldCount > 0,
      soldCount,
      eventCount: eventIds.length,
      eventIds,
    };
  }

  private seatIdsOf(map: SeatMapData): Set<string> {
    return new Set(map.sections.flatMap((s) => s.seats.map((seat) => seat.id).filter(Boolean)));
  }

  private sectionIdsOf(map: SeatMapData): Set<string> {
    return new Set(map.sections.map((s) => s.id).filter(Boolean));
  }

  /** Detect section/seat removals or wholesale replacements. */
  private detectDestructiveChanges(before: SeatMapData, after: SeatMapData): string[] {
    const reasons: string[] = [];
    const beforeSections = this.sectionIdsOf(before);
    const afterSections = this.sectionIdsOf(after);
    for (const id of beforeSections) {
      if (!afterSections.has(id)) reasons.push('Eliminación de sección');
    }
    const beforeSeats = this.seatIdsOf(before);
    const afterSeats = this.seatIdsOf(after);
    let removedSeats = 0;
    for (const id of beforeSeats) {
      if (!afterSeats.has(id)) removedSeats += 1;
    }
    if (removedSeats > 0) reasons.push(`${removedSeats} butaca(s) eliminada(s)`);
    if (before.sections.length > 0 && after.sections.length === 0) {
      reasons.push('Mapa vaciado');
    }
    return reasons;
  }

  private assertEditableStatus(status: LayoutPublishStatus, allowArchived = false) {
    if (status === LayoutPublishStatus.ARCHIVED && !allowArchived) {
      throw new ConflictException(
        'El layout está archivado. Restaura una versión o crea uno nuevo.'
      );
    }
  }

  private async createSnapshot(
    layoutId: string,
    mapData: SeatMapData,
    meta: {
      version: number;
      publishStatus: LayoutPublishStatus;
      metadata?: unknown;
      label?: string;
      createdBy?: string;
    }
  ) {
    return this.prisma.venueLayoutSnapshot.create({
      data: {
        layoutId,
        version: meta.version,
        mapData: mapData as object,
        metadata: (meta.metadata as object) ?? undefined,
        publishStatus: meta.publishStatus,
        label: meta.label ?? null,
        createdBy: meta.createdBy ?? null,
      },
    });
  }

  async getWorkflow(venueId: string, organizationId: string) {
    const { layout } = await this.getActiveLayout(venueId, organizationId);
    const sales = await this.getLayoutSalesLock(layout.id);
    const snapshots = await this.prisma.venueLayoutSnapshot.findMany({
      where: { layoutId: layout.id },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        version: true,
        publishStatus: true,
        label: true,
        createdBy: true,
        createdAt: true,
      },
    });
    return {
      layoutId: layout.id,
      version: layout.version,
      publishStatus: layout.publishStatus,
      publishedAt: layout.publishedAt,
      reviewSubmittedAt: layout.reviewSubmittedAt,
      salesLocked: sales.locked,
      soldTicketCount: sales.soldCount,
      linkedEventCount: sales.eventCount,
      snapshots,
    };
  }

  async submitForReview(venueId: string, organizationId: string, userId: string) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    this.assertEditableStatus(layout.publishStatus);
    if (layout.publishStatus === LayoutPublishStatus.PUBLISHED) {
      throw new ConflictException('El layout ya está publicado.');
    }
    if (layout.publishStatus === LayoutPublishStatus.IN_REVIEW) {
      return this.getWorkflow(venueId, organizationId);
    }

    const mapData = layout.mapData as SeatMapData;
    const validation = validateGeometry(resolveGeometry(normalizeSeatMap(mapData)));
    const errors = validation.issues.filter((i) => i.severity === 'error');
    if (errors.length) {
      throw new BadRequestException({
        message: 'Corrige los errores de geometría antes de enviar a revisión.',
        issues: errors.slice(0, 12),
      });
    }

    await this.prisma.venueLayout.update({
      where: { id: layout.id },
      data: {
        publishStatus: LayoutPublishStatus.IN_REVIEW,
        reviewSubmittedAt: new Date(),
        reviewSubmittedBy: userId,
      },
    });

    await this.audit.log({
      action: 'LAYOUT_SUBMIT_REVIEW',
      entityType: 'VenueLayout',
      entityId: layout.id,
      organizationId,
      userId,
      metadata: { venueId, venueName: venue.name, version: layout.version },
    });

    return this.getWorkflow(venueId, organizationId);
  }

  async revertToDraft(venueId: string, organizationId: string, userId: string) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    if (layout.publishStatus !== LayoutPublishStatus.IN_REVIEW) {
      throw new ConflictException('Solo layouts en revisión pueden volver a borrador.');
    }
    await this.prisma.venueLayout.update({
      where: { id: layout.id },
      data: {
        publishStatus: LayoutPublishStatus.DRAFT,
        reviewSubmittedAt: null,
        reviewSubmittedBy: null,
      },
    });
    await this.audit.log({
      action: 'LAYOUT_REVERT_DRAFT',
      entityType: 'VenueLayout',
      entityId: layout.id,
      organizationId,
      userId,
      metadata: { venueId, venueName: venue.name },
    });
    return this.getWorkflow(venueId, organizationId);
  }

  async publishLayout(venueId: string, organizationId: string, userId: string) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    this.assertEditableStatus(layout.publishStatus);
    if (layout.publishStatus === LayoutPublishStatus.PUBLISHED) {
      return this.getWorkflow(venueId, organizationId);
    }

    const mapData = layout.mapData as SeatMapData;
    if (!mapData.sections?.length) {
      throw new BadRequestException('El mapa no tiene secciones.');
    }
    const validation = validateGeometry(resolveGeometry(normalizeSeatMap(mapData)));
    const errors = validation.issues.filter((i) => i.severity === 'error');
    if (errors.length) {
      throw new BadRequestException({
        message: 'No se puede publicar: corrige los errores de geometría.',
        issues: errors.slice(0, 12),
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.venueLayout.update({
        where: { id: layout.id },
        data: {
          publishStatus: LayoutPublishStatus.PUBLISHED,
          publishedAt: now,
          publishedBy: userId,
          reviewSubmittedAt: layout.reviewSubmittedAt ?? now,
          reviewSubmittedBy: layout.reviewSubmittedBy ?? userId,
        },
      });
      await tx.venueLayoutSnapshot.create({
        data: {
          layoutId: layout.id,
          version: layout.version,
          mapData: mapData as object,
          metadata: (layout.metadata as object) ?? undefined,
          publishStatus: LayoutPublishStatus.PUBLISHED,
          label: `Publicado v${layout.version}`,
          createdBy: userId,
        },
      });
    });

    await this.audit.log({
      action: 'LAYOUT_PUBLISH',
      entityType: 'VenueLayout',
      entityId: layout.id,
      organizationId,
      userId,
      metadata: {
        venueId,
        venueName: venue.name,
        version: layout.version,
        validationWarnings: validation.issues.filter((i) => i.severity === 'warning').length,
      },
    });

    this.logger.log(`Layout ${layout.id} published for venue ${venueId} v${layout.version}`);
    return this.getWorkflow(venueId, organizationId);
  }

  async archiveLayout(venueId: string, organizationId: string, userId: string) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    if (layout.publishStatus !== LayoutPublishStatus.PUBLISHED) {
      throw new ConflictException('Solo layouts publicados pueden archivarse.');
    }
    const sales = await this.getLayoutSalesLock(layout.id);
    if (sales.locked) {
      throw new ConflictException(
        `No se puede archivar: ${sales.soldCount} boleto(s) vendido(s) en ${sales.eventCount} evento(s).`
      );
    }

    const now = new Date();
    await this.prisma.venueLayout.update({
      where: { id: layout.id },
      data: {
        publishStatus: LayoutPublishStatus.ARCHIVED,
        archivedAt: now,
        archivedBy: userId,
      },
    });

    await this.audit.log({
      action: 'LAYOUT_ARCHIVE',
      entityType: 'VenueLayout',
      entityId: layout.id,
      organizationId,
      userId,
      metadata: { venueId, venueName: venue.name, version: layout.version },
    });

    return this.getWorkflow(venueId, organizationId);
  }

  async rollbackToSnapshot(
    venueId: string,
    organizationId: string,
    snapshotId: string,
    userId: string,
    confirmaRetiro?: boolean
  ) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    const sales = await this.getLayoutSalesLock(layout.id);
    if (sales.locked) {
      throw new ForbiddenException(
        `Rollback bloqueado: ${sales.soldCount} boleto(s) vendido(s) vinculan este layout.`
      );
    }

    const snapshot = await this.prisma.venueLayoutSnapshot.findFirst({
      where: { id: snapshotId, layoutId: layout.id },
    });
    if (!snapshot) throw new NotFoundException('Snapshot not found');

    const currentMap = layout.mapData as SeatMapData;
    await this.createSnapshot(layout.id, currentMap, {
      version: layout.version,
      publishStatus: layout.publishStatus,
      metadata: layout.metadata,
      label: `Antes de rollback a v${snapshot.version}`,
      createdBy: userId,
    });

    const targetMap = snapshot.mapData as unknown as SeatMapData;
    await this.saveMap(venueId, organizationId, targetMap, {
      userId,
      skipDestructiveCheck: true,
      forceDraft: true,
      allowArchived: true,
      confirmaRetiro,
    });

    await this.audit.log({
      action: 'LAYOUT_ROLLBACK',
      entityType: 'VenueLayout',
      entityId: layout.id,
      organizationId,
      userId,
      metadata: {
        venueId,
        venueName: venue.name,
        snapshotId,
        targetVersion: snapshot.version,
      },
    });

    return this.getWorkflow(venueId, organizationId);
  }

  private layoutToMapData(
    layout: {
      metadata?: unknown;
      sections: Array<{
        id: string;
        name: string;
        slug: string;
        color: string;
        metadata?: unknown;
        seats: Array<{
          id: string;
          label: string;
          x: number;
          y: number;
          rotation?: number | null;
          tier: string | null;
          coord3d: unknown;
          viewQuality?: number | null;
          row?: { label: string } | null;
        }>;
      }>;
      mapData: unknown;
    },
    opts?: { capacityFrom?: SeatMapData | null }
  ): SeatMapData {
    if (layout.sections.length > 0) {
      const stored = (layout.mapData as SeatMapData | null) ?? null;
      // Planos guardados antes de que la fila de la zona guardara su aforo: se recupera del `mapData` guardado (por id o slug).
      const respaldo = opts && 'capacityFrom' in opts ? opts.capacityFrom : stored;
      const sections = layout.sections.map((sec) => {
        const meta = (sec.metadata as Record<string, unknown> | null) ?? {};
        const delRespaldo = respaldo?.sections?.find(
          (x) => x.id === sec.id || (!!x.slug && x.slug === sec.slug)
        );
        const capacity =
          sec.seats.length === 0
            ? (standingCapacity(meta.capacity) ?? standingCapacity(delRespaldo?.capacity))
            : undefined;
        return {
          id: sec.id,
          name: sec.name,
          slug: sec.slug,
          color: sec.color,
          shape: (meta.shape as SeatMapSection['shape']) ?? undefined,
          blocks: (meta.blocks as SeatMapSection['blocks']) ?? undefined,
          rake: typeof meta.rake === 'number' ? meta.rake : undefined,
          seatPitch: typeof meta.seatPitch === 'number' ? meta.seatPitch : undefined,
          rowPitch: typeof meta.rowPitch === 'number' ? meta.rowPitch : undefined,
          curvature: typeof meta.curvature === 'number' ? meta.curvature : undefined,
          levelId: typeof meta.levelId === 'string' ? meta.levelId : undefined,
          capacity,
          seats: sec.seats.map((s) => {
            const c3 = s.coord3d as
              | {
                  x: number;
                  y: number;
                  z: number;
                  pitch?: number;
                  roll?: number;
                  visibility?: SeatMapData['sections'][0]['seats'][0]['visibility'];
                  levelId?: string;
                  metadata?: Record<string, unknown>;
                }
              | null
              | undefined;
            const visibility =
              c3?.visibility ??
              (s.viewQuality != null
                ? s.viewQuality <= 0
                  ? { blocked: true }
                  : s.viewQuality <= 0.5
                    ? { restrictedView: true }
                    : s.viewQuality >= 0.95
                      ? { premiumView: true }
                      : undefined
                : undefined);
            return {
              id: s.id,
              label: s.label,
              x: s.x,
              y: s.y,
              rotation: s.rotation ?? undefined,
              tier: s.tier ?? 'standard',
              row: s.row?.label ?? undefined,
              coord3d: c3
                ? { x: c3.x, y: c3.y, z: c3.z, pitch: c3.pitch, roll: c3.roll }
                : undefined,
              position: c3 ? { x: c3.x, y: c3.y, z: c3.z } : undefined,
              elevation: c3?.y,
              rotation3d:
                c3 || s.rotation != null
                  ? {
                      x: c3?.pitch ?? 0,
                      y: s.rotation ?? 0,
                      z: c3?.roll ?? 0,
                    }
                  : undefined,
              visibility,
              levelId: c3?.levelId,
              metadata: c3?.metadata,
            };
          }),
        };
      });
      const xs = sections.flatMap((s) => s.seats.map((seat) => seat.x));
      const ys = sections.flatMap((s) => s.seats.map((seat) => seat.y));
      const pad = 40;
      const minX = (xs.length ? Math.min(...xs) : 0) - pad;
      const minY = (ys.length ? Math.min(...ys) : 0) - pad;
      const maxX = (xs.length ? Math.max(...xs) : 800) + pad;
      const maxY = (ys.length ? Math.max(...ys) : 500) + pad;
      return {
        version: 3,
        sections,
        viewport: {
          minX,
          minY,
          width: Math.max(maxX - minX, 100),
          height: Math.max(maxY - minY, 100),
        },
        venue: stored?.venue ?? (layout.metadata as SeatMapData['venue']) ?? undefined,
      };
    }
    return (
      (layout.mapData as SeatMapData) ?? {
        version: 3,
        sections: [],
        viewport: { width: 800, height: 500, minX: 0, minY: 0 },
      }
    );
  }

  private seatCoord3d(seat: SeatMapData['sections'][0]['seats'][0]): object | undefined {
    const elev = seat.elevation ?? seat.position?.y ?? seat.coord3d?.y ?? 0;
    const x = seat.position?.x ?? seat.coord3d?.x ?? seat.x;
    const z = seat.position?.z ?? seat.coord3d?.z ?? seat.y;
    const pitch = seat.rotation3d?.x ?? seat.coord3d?.pitch;
    const roll = seat.rotation3d?.z ?? seat.coord3d?.roll;
    return {
      x,
      y: elev,
      z,
      ...(pitch != null ? { pitch } : {}),
      ...(roll != null ? { roll } : {}),
      ...(seat.visibility ? { visibility: seat.visibility } : {}),
      ...(seat.levelId ? { levelId: seat.levelId } : {}),
      ...(seat.metadata ? { metadata: seat.metadata } : {}),
    };
  }

  private viewQualityFromVisibility(
    visibility: SeatMapData['sections'][0]['seats'][0]['visibility']
  ): number | null {
    if (!visibility) return null;
    if (visibility.blocked) return 0;
    if (visibility.restrictedView) return 0.4;
    if (visibility.premiumView) return 1;
    return null;
  }

  async saveMap(
    venueId: string,
    organizationId: string,
    mapData: SeatMapData,
    opts?: {
      userId?: string;
      skipDestructiveCheck?: boolean;
      forceDraft?: boolean;
      allowArchived?: boolean;
      /** Quien guarda ya aceptó que haya lugares generales que salen de la venta por el cupo nuevo. */
      confirmaRetiro?: boolean;
    }
  ) {
    const { layout, venue } = await this.getActiveLayout(venueId, organizationId);
    this.assertEditableStatus(layout.publishStatus, opts?.allowArchived);

    const currentMap = layout.mapData as SeatMapData;
    const destructive = this.detectDestructiveChanges(currentMap, mapData);
    const sales = await this.getLayoutSalesLock(layout.id);

    if (
      !opts?.skipDestructiveCheck &&
      destructive.length &&
      layout.publishStatus === LayoutPublishStatus.PUBLISHED &&
      !sales.locked
    ) {
      // Republicar requiere volver a borrador tras cambios estructurales.
      layout.publishStatus = LayoutPublishStatus.DRAFT;
    }

    const movidos = await this.prisma.$transaction(async (tx) => {
      // Guardar y publicar el mismo plano se forman: el cupo que aplica cada uno es el vigente.
      const vigente = await this.bloqueaPlano(tx, layout.id);

      // Ensure a single active layout per venue (legacy seeds left orphans).
      await tx.venueLayout.updateMany({
        where: { venueId, id: { not: layout.id }, isActive: true },
        data: { isActive: false },
      });

      const existingSections = await tx.section.findMany({
        where: { layoutId: layout.id },
        include: { seats: true, rows: true },
      });
      const keepSectionIds = new Set(mapData.sections.map((s) => s.id).filter(Boolean));
      const orphanSections = existingSections.filter((s) => !keepSectionIds.has(s.id));

      // Butaca → zona en el plano nuevo. Las que solo cambian de zona se conservan (la misma fila en la base, con sus
      // boletos y apartados); se borran únicamente las que el plano ya no trae en ninguna, y ninguna que alguien tenga.
      const destino = new Map(
        mapData.sections.flatMap((s) => s.seats.map((seat) => [seat.id, s.id] as const))
      );
      const quitadas = existingSections.flatMap((s) =>
        s.seats.map((seat) => seat.id).filter((id) => !destino.has(id))
      );
      // Sus boletos generales no tienen butaca que los cuide: se revisan las zonas que se van del plano y las de pie
      // que pasan a butacas. Si no se rechaza aquí, el plano ya no se podría publicar.
      const zonasNuevas = new Map(
        mapData.sections.map((s, i) => [s.slug || `section-${i}`, s.seats?.length ?? 0])
      );
      const zonasQueSeVan = existingSections
        .filter((s) => {
          const butacas = zonasNuevas.get(s.slug);
          return butacas === undefined || (!s.seats.length && butacas > 0);
        })
        .map((s) => s.slug);
      const enUso = await lugaresEnUso(tx, quitadas);
      if (zonasQueSeVan.length) {
        enUso.push(
          ...(await generalesEnUso(tx, {
            event: { ...eventoSinTerminar(), seatMap: { layoutId: layout.id } },
            offer: { zone: { in: zonasQueSeVan } },
          }))
        );
      }
      if (enUso.length) throw planoQuitaLugaresEnUso(enUso);
      if (
        !opts?.skipDestructiveCheck &&
        destructive.length &&
        layout.publishStatus === LayoutPublishStatus.PUBLISHED &&
        sales.locked
      ) {
        throw new ForbiddenException({
          message: 'Edición destructiva bloqueada: hay ventas vinculadas a este mapa publicado.',
          reasons: destructive,
          soldTicketCount: sales.soldCount,
        });
      }
      await quitarButacas(tx, quitadas);

      // Un id de butaca que ya es de otro plano no se toma ni se mueve: esa butaca es de otro recinto.
      const propias = new Set(existingSections.flatMap((s) => s.seats.map((seat) => seat.id)));
      const ajenas = await butacasDeOtroPlano(
        tx,
        [...destino.keys()].filter((id) => id && !id.startsWith('tmp-') && !propias.has(id))
      );

      // La que se muda suelta antes su etiqueta, y la zona que se va, su slug: así otra puede usarlos.
      for (const section of existingSections) {
        for (const seat of section.seats) {
          if (!destino.has(seat.id) || destino.get(seat.id) === section.id) continue;
          await tx.seat.update({
            where: { id: seat.id },
            data: { label: `${seat.label}~${seat.id}` },
          });
        }
      }
      for (const section of orphanSections) {
        await tx.section.update({
          where: { id: section.id },
          data: { slug: `${section.slug}~${section.id}` },
        });
      }

      for (let i = 0; i < mapData.sections.length; i++) {
        const sec = mapData.sections[i];
        let section = sec.id
          ? await tx.section.findFirst({ where: { id: sec.id, layoutId: layout.id } })
          : null;
        if (!section && sec.slug) {
          section = await tx.section.findFirst({
            where: { layoutId: layout.id, slug: sec.slug },
          });
        }

        // Zona de pie: su aforo vive en la fila (la lectura lo devuelve). Con butacas manda el número de butacas y no se guarda.
        const standing =
          (sec.seats?.length ?? 0) === 0 ? standingCapacity(sec.capacity) : undefined;
        const sectionMetadata = {
          ...(standing != null ? { capacity: standing } : {}),
          ...(sec.shape ? { shape: sec.shape } : {}),
          ...(sec.blocks ? { blocks: sec.blocks } : {}),
          ...(sec.rake != null ? { rake: sec.rake } : {}),
          ...(sec.seatPitch != null ? { seatPitch: sec.seatPitch } : {}),
          ...(sec.rowPitch != null ? { rowPitch: sec.rowPitch } : {}),
          ...(sec.curvature != null ? { curvature: sec.curvature } : {}),
          ...(sec.levelId ? { levelId: sec.levelId } : {}),
        };
        const sectionMetadataPayload =
          Object.keys(sectionMetadata).length > 0 ? (sectionMetadata as object) : null;

        if (section) {
          section = await tx.section.update({
            where: { id: section.id },
            data: {
              name: sec.name,
              slug: sec.slug || `section-${i}`,
              color: sec.color || '#737373',
              sortOrder: i,
              metadata: sectionMetadataPayload,
            },
          });
        } else {
          const createData: {
            id?: string;
            layoutId: string;
            name: string;
            slug: string;
            color: string;
            sortOrder: number;
            metadata: object | null;
          } = {
            layoutId: layout.id,
            name: sec.name,
            slug: sec.slug || `section-${i}`,
            color: sec.color || '#737373',
            sortOrder: i,
            metadata: sectionMetadataPayload,
          };
          if (sec.id && !sec.id.startsWith('tmp-')) createData.id = sec.id;
          section = await tx.section.create({ data: createData });
        }

        const rowLabels = Array.from(
          new Set(sec.seats.map((s) => s.row || s.label.split('-')[0] || 'A'))
        );
        const rowByLabel = new Map<string, string>();
        for (let ri = 0; ri < rowLabels.length; ri++) {
          const label = rowLabels[ri];
          const existingRow = await tx.seatRow.findFirst({
            where: { sectionId: section.id, label },
          });
          if (existingRow) {
            rowByLabel.set(label, existingRow.id);
          } else {
            const row = await tx.seatRow.create({
              data: { sectionId: section.id, label, sortOrder: ri },
            });
            rowByLabel.set(label, row.id);
          }
        }

        for (const seat of sec.seats) {
          const rowLabel = seat.row || seat.label.split('-')[0] || 'A';
          const rowId = rowByLabel.get(rowLabel)!;
          const id = seat.id && !ajenas.has(seat.id) ? seat.id : undefined;
          const existing = id ? await tx.seat.findFirst({ where: { id } }) : null;
          if (existing) {
            await tx.seat.update({
              where: { id: existing.id },
              data: {
                sectionId: section.id,
                label: seat.label,
                x: seat.x,
                y: seat.y,
                rotation: seat.rotation ?? seat.rotation3d?.y ?? 0,
                tier: seat.tier ?? 'standard',
                rowId,
                coord3d: this.seatCoord3d(seat),
                viewQuality: this.viewQualityFromVisibility(seat.visibility),
              },
            });
          } else {
            const seatData: {
              id?: string;
              sectionId: string;
              rowId: string;
              label: string;
              x: number;
              y: number;
              rotation: number;
              tier: string;
              coord3d?: object;
              viewQuality?: number | null;
            } = {
              sectionId: section.id,
              rowId,
              label: seat.label,
              x: seat.x,
              y: seat.y,
              rotation: seat.rotation ?? seat.rotation3d?.y ?? 0,
              tier: seat.tier ?? 'standard',
              coord3d: this.seatCoord3d(seat),
              viewQuality: this.viewQualityFromVisibility(seat.visibility),
            };
            if (id && !id.startsWith('tmp-')) seatData.id = id;
            await tx.seat.create({ data: seatData });
          }
        }
      }

      // Ya sin butacas (las que seguían en uso se mudaron arriba).
      if (orphanSections.length) {
        const ids = orphanSections.map((s) => s.id);
        await tx.seatRow.deleteMany({ where: { sectionId: { in: ids } } });
        await tx.section.deleteMany({ where: { id: { in: ids } } });
      }

      // Refresh mapData with DB ids
      const refreshed = await tx.venueLayout.findUnique({
        where: { id: layout.id },
        include: {
          sections: {
            include: { seats: { include: { row: true } } },
            orderBy: { sortOrder: 'asc' },
          },
        },
      });
      // El respaldo del aforo es lo que llegó ahora, no el mapa viejo: una zona que cambió no arrastra su cupo anterior.
      const nextMap = refreshed
        ? this.layoutToMapData(refreshed, { capacityFrom: mapData })
        : mapData;
      if (mapData.venue) nextMap.venue = mapData.venue;
      // Preserve section geometry params that may only exist on inbound payload
      for (const sec of mapData.sections) {
        const target = nextMap.sections.find((s) => s.id === sec.id || s.slug === sec.slug);
        if (!target) continue;
        if (sec.blocks) target.blocks = sec.blocks;
        if (sec.rake != null) target.rake = sec.rake;
        if (sec.seatPitch != null) target.seatPitch = sec.seatPitch;
        if (sec.rowPitch != null) target.rowPitch = sec.rowPitch;
        if (sec.curvature != null) target.curvature = sec.curvature;
        if (sec.levelId) target.levelId = sec.levelId;
      }
      nextMap.version = 3;

      const publishPatch =
        opts?.forceDraft ||
        (layout.publishStatus === LayoutPublishStatus.PUBLISHED && destructive.length)
          ? {
              publishStatus: LayoutPublishStatus.DRAFT,
              publishedAt: null,
              publishedBy: null,
              reviewSubmittedAt: null,
              reviewSubmittedBy: null,
              archivedAt: null,
              archivedBy: null,
            }
          : {};

      await tx.venueLayout.update({
        where: { id: layout.id },
        data: {
          mapData: nextMap as object,
          metadata: (mapData.venue as object) ?? undefined,
          version: { increment: 1 },
          ...publishPatch,
        },
      });

      const cuposAntes = cuposGuardados(existingSections, vigente);
      return this.ajustarCuposDelPlano(tx, layout.id, cuposAntes, mapData, opts);
    });
    await this.anotaCupos(movidos, organizationId, opts?.userId);

    if (destructive.length && opts?.userId) {
      await this.audit.log({
        action: sales.locked ? 'LAYOUT_SAVE_BLOCKED_ATTEMPT' : 'LAYOUT_SAVE_DESTRUCTIVE',
        entityType: 'VenueLayout',
        entityId: layout.id,
        organizationId,
        userId: opts.userId,
        metadata: {
          venueId,
          venueName: venue.name,
          reasons: destructive,
          salesLocked: sales.locked,
        },
      });
    }

    this.logger.log(`Map saved for venue ${venueId}`);
    return this.getActiveLayout(venueId, organizationId);
  }

  /**
   * Guardar el plano aplica el cupo nuevo de sus zonas de pie a los eventos que lo usan y no han terminado, igual que
   * las butacas que se quitan. Solo las zonas cuyo cupo cambió; sin cupo escrito no se mueve nada.
   */
  private async ajustarCuposDelPlano(
    tx: Prisma.TransactionClient,
    layoutId: string,
    antes: Map<string, number>,
    mapData: SeatMapData,
    opts?: { userId?: string; confirmaRetiro?: boolean }
  ): Promise<CupoMovido[]> {
    const cambiados = new Map<string, number>();
    mapData.sections.forEach((sec, i) => {
      if (sec.seats?.length) return;
      const cupo = standingCapacity(sec.capacity);
      const slug = sec.slug || `section-${i}`;
      if (cupo != null && cupo !== antes.get(slug)) cambiados.set(slug, cupo);
    });
    if (!cambiados.size) return [];

    const ofertas = await tx.offer.findMany({
      where: {
        zone: { in: [...cambiados.keys()] },
        event: { ...eventoSinTerminar(), seatMap: { layoutId } },
      },
      select: {
        id: true,
        eventId: true,
        name: true,
        zone: true,
        event: { select: { title: true } },
      },
      orderBy: { id: 'asc' },
    });
    const movidos: CupoMovido[] = [];
    for (const oferta of ofertas) {
      const cupo = cambiados.get(oferta.zone) as number;
      const movido = await ajustarCupoDePie(tx, oferta, cupo, opts?.userId ?? 'plano');
      const diferencia = movido.devueltos - movido.sacados;
      if (!diferencia) continue;
      await tx.offer.update({
        where: { id: oferta.id },
        data: {
          totalQuantity: { increment: diferencia },
          remainingQuantity: { increment: diferencia },
        },
      });
      movidos.push({
        eventId: oferta.eventId,
        evento: oferta.event.title,
        zona: oferta.zone,
        nombre: oferta.name,
        cupo,
        ...movido,
      });
    }
    this.exigeConfirmacion(movidos, opts?.confirmaRetiro);
    return movidos;
  }

  /** Dentro de la transacción: sin confirmación, el 409 la deshace entera. */
  private exigeConfirmacion(movidos: CupoMovido[], confirmado?: boolean) {
    const salen: ZonaSobrante[] = movidos
      .filter((m) => m.sacados > 0)
      .map((m) => ({
        eventId: m.eventId,
        evento: m.evento,
        zona: m.nombre,
        cupo: m.cupo,
        sobran: m.sacados,
      }));
    if (salen.length && !confirmado) throw cupoSacaDeLaVenta(salen);
  }

  private async anotaCupos(movidos: CupoMovido[], organizationId: string, userId?: string) {
    for (const m of movidos) {
      if (!m.sacados && !m.devueltos) continue;
      await this.audit.log({
        action: m.sacados ? 'EVENT_STANDING_STOCK_BLOCKED' : 'EVENT_STANDING_STOCK_RELEASED',
        entityType: 'Event',
        entityId: m.eventId,
        organizationId,
        userId,
        metadata: { zona: m.zona, cupo: m.cupo, lugares: m.sacados || m.devueltos },
      });
    }
  }

  /**
   * Toma el plano y devuelve su mapa vigente. Publicar lo toma compartido (varias fechas a la vez); guardar y «Quitar»,
   * en exclusiva: así ninguno aplica un cupo viejo ni se cruzan sus candados de ofertas.
   */
  private async bloqueaPlano(
    tx: Prisma.TransactionClient,
    layoutId: string,
    para: 'publicar' | 'cambiar' = 'cambiar'
  ) {
    const candado = Prisma.raw(para === 'publicar' ? 'FOR SHARE' : 'FOR NO KEY UPDATE');
    const filas = await tx.$queryRaw<Array<{ mapData: unknown }>>`
      SELECT "mapData" FROM "VenueLayout" WHERE id = ${layoutId} ${candado}`;
    return (filas[0]?.mapData ?? null) as SeatMapData | null;
  }

  private async assertEventoPropio(eventId: string, organizationId: string) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId },
      select: { id: true },
    });
    if (!event) throw new NotFoundException('Event not found');
  }

  /** Zonas de pie con generales fuera de venta porque sobran por cupo: el aviso del panel hasta que se resuelva. */
  async sobrantesDeCupo(eventId: string, organizationId: string) {
    await this.assertEventoPropio(eventId, organizationId);
    const fuera = { status: TicketStatus.BLOCKED, ...SOBRA_POR_CUPO };
    const ofertas = await this.prisma.offer.findMany({
      where: { eventId, tickets: { some: fuera } },
      select: { id: true, name: true, totalQuantity: true },
      orderBy: { name: 'asc' },
    });
    return Promise.all(
      ofertas.map(async (o) => ({
        offerId: o.id,
        zona: o.name,
        cupo: o.totalQuantity,
        sobran: await this.prisma.ticket.count({ where: { offerId: o.id, ...fuera } }),
      }))
    );
  }

  /**
   * «Quitar»: borra para siempre los generales que sobran por cupo. Nunca lo vendido, apartado o bloqueado a mano, ni un
   * boleto con historia (lecturas en puerta, traspasos o reventa), que se queda fuera de venta.
   */
  async quitarSobrantes(eventId: string, organizationId: string, vistos: number, userId?: string) {
    await this.assertEventoPropio(eventId, organizationId);
    const quitados = await this.prisma.$transaction(async (tx) => {
      // El plano y las ofertas primero, como al ajustar el cupo: lo que se cuenta es lo que se borra.
      const plano = await tx.eventSeatMap.findUnique({
        where: { eventId },
        select: { layoutId: true },
      });
      if (plano) await this.bloqueaPlano(tx, plano.layoutId);
      await tx.$queryRaw`SELECT id FROM "Offer" WHERE "eventId" = ${eventId} ORDER BY id FOR NO KEY UPDATE`;
      const hay = await tx.ticket.count({
        where: { eventId, status: TicketStatus.BLOCKED, ...SOBRA_POR_CUPO },
      });
      if (hay > vistos) {
        throw new ConflictException({
          statusCode: 409,
          code: 'SOBRANTES_CAMBIARON',
          message: `Ahora sobran ${hay} lugares, no ${vistos}. Revisa el aviso y vuelve a confirmar.`,
        });
      }
      return tx.$executeRaw`
      DELETE FROM "Ticket" AS t
       WHERE t."eventId" = ${eventId}
         AND t."seatId" IS NULL
         AND t."orderItemId" IS NULL
         AND t.status = 'BLOCKED'::"TicketStatus"
         AND EXISTS (SELECT 1 FROM "InventoryBlock" b
                      WHERE b."ticketId" = t.id AND b.category = ${SOBRA_CUPO} AND b."releasedAt" IS NULL)
         AND NOT EXISTS (SELECT 1 FROM "TicketScan" h WHERE h."ticketId" = t.id)
         AND NOT EXISTS (SELECT 1 FROM "TicketTransfer" h WHERE h."ticketId" = t.id)
         AND NOT EXISTS (SELECT 1 FROM "ResaleListing" h WHERE h."ticketId" = t.id)`;
    });
    if (quitados) {
      await this.audit.log({
        action: 'EVENT_STANDING_STOCK_REMOVED',
        entityType: 'Event',
        entityId: eventId,
        organizationId,
        userId,
        metadata: { lugares: quitados },
      });
    }
    return { quitados };
  }

  async applyTemplate(
    venueId: string,
    organizationId: string,
    template: LayoutTemplateId,
    opts?: { capacity?: number; sectionCount?: number; dryRun?: boolean }
  ) {
    const mapData = generateLayoutTemplate(template, {
      capacity: opts?.capacity,
      sectionCount: opts?.sectionCount,
      idPrefix: `${venueId.slice(-6)}-${template}`,
    });
    if (opts?.dryRun) return this.previewMap(venueId, organizationId, mapData);
    return this.saveMap(venueId, organizationId, mapData);
  }

  /**
   * Vista previa (dryRun, 20-12-2026): el mapa que se guardaría, sin guardarlo. Para que la app
   * enseñe la propuesta y el organizador decida; para quedarse con él se manda a `PUT layout`.
   */
  private async previewMap(venueId: string, organizationId: string, mapData: SeatMapData) {
    const venue = await this.prisma.venue.findFirst({
      where: { id: venueId, organizationId },
      select: { id: true, name: true, slug: true },
    });
    if (!venue) throw new NotFoundException('Venue not found');
    return { dryRun: true as const, venue, mapData, summary: summarizeMap(mapData) };
  }

  /**
   * «Describe la sala»: la IA (por la puerta de Zynora) entiende el tipo de recinto, aforo, zonas y nombres;
   * el motor dibuja. Sin IA o si falla, el intérprete local hace lo mismo con palabras clave.
   */
  async suggestFromPrompt(
    venueId: string,
    organizationId: string,
    prompt: string,
    opts?: { dryRun?: boolean }
  ) {
    const brief: VenueBrief =
      (await this.venueAi.interpret(prompt)) ?? suggestTemplateFromPrompt(prompt);
    const mapData = generateLayoutTemplate(brief.template, {
      capacity: brief.capacity,
      sectionCount: brief.sectionCount,
      idPrefix: `${venueId.slice(-6)}-${brief.template}`,
    });
    const names = brief.sectionNames ?? [];
    if (names.length) {
      mapData.sections = mapData.sections.map((sec, i) =>
        names[i] ? { ...sec, name: names[i] } : sec
      );
    }
    if (opts?.dryRun) return this.previewMap(venueId, organizationId, mapData);
    return this.saveMap(venueId, organizationId, mapData);
  }

  /**
   * Chat del editor: convierte un pedido («quita la última fila de VIP») en operaciones. No lee ni guarda
   * el mapa: el editor manda el resumen de lo que tiene en pantalla y aplica los cambios ahí.
   */
  async editWithAi(
    venueId: string,
    organizationId: string,
    body: { message?: string; zones?: unknown; history?: unknown }
  ) {
    const venue = await this.prisma.venue.findFirst({
      where: { id: venueId, organizationId },
      select: { id: true },
    });
    if (!venue) throw new NotFoundException('Recinto no encontrado');
    const message = String(body?.message ?? '')
      .trim()
      .slice(0, 1500);
    if (!message) throw new BadRequestException('Escribe qué quieres cambiar.');
    const answer = await planMapEdit(
      new Logger('EditarMapaIA'),
      sanitizeZones(body.zones),
      sanitizeTurns(body.history),
      message
    );
    if (!answer) {
      throw new ServiceUnavailableException(
        'La IA no contestó. Tu mapa no cambió: vuelve a enviarlo.'
      );
    }
    return answer;
  }

  /**
   * «Desde un plano»: la IA lee la imagen o PDF del recinto (escenario, zonas, niveles) y el motor dibuja
   * todas las butacas a escala con el aforo exacto. Devuelve la propuesta SIN guardarla: el editor la
   * muestra junto al plano original y el administrador la aplica.
   */
  async proposeFromPlan(
    venueId: string,
    organizationId: string,
    body: { file?: string; capacity?: number; notes?: string }
  ) {
    const venue = await this.prisma.venue.findFirst({
      where: { id: venueId, organizationId },
      select: { id: true },
    });
    if (!venue) throw new NotFoundException('Recinto no encontrado');
    const capacity = Math.round(Number(body.capacity));
    if (!Number.isFinite(capacity) || capacity < 20 || capacity > 120000) {
      throw new BadRequestException('Indica el número de lugares (entre 20 y 120,000).');
    }
    const match =
      /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(
        String(body.file ?? '')
      );
    if (!match) {
      throw new BadRequestException('Sube el plano como imagen PNG, JPG o WebP, o como PDF.');
    }
    const data = match[2]!;
    if (data.length > 7_000_000) {
      throw new BadRequestException('El plano pesa más de 5 MB. Súbelo más ligero.');
    }
    if (!this.venueAi.isConfigured()) {
      throw new ServiceUnavailableException(
        'La lectura de planos con IA no está disponible en este servidor. Usa una plantilla o un recinto real.'
      );
    }
    const brief = await this.venueAi.readPlan(
      { mediaType: match[1] as PlanImage['mediaType'], data },
      capacity,
      String(body.notes ?? '')
    );
    if (!brief) {
      throw new UnprocessableEntityException(
        'No pudimos leer las zonas del plano. Prueba con una imagen más clara o escribe en notas cómo es la sala.'
      );
    }
    const mapData = generateFromPlan(brief, { idPrefix: `${venueId.slice(-6)}-plano` });
    return { mapData, brief };
  }

  async importAiSections(venueId: string, organizationId: string, sections: SeatMapSection[]) {
    const current = await this.getActiveLayout(venueId, organizationId);
    const mapData: SeatMapData = {
      ...(current.layout.mapData as SeatMapData),
      sections: sections.map((s, i) => ({
        ...s,
        id: s.id || `sec-${i}`,
        slug: s.slug || `section-${i}`,
        color: s.color || '#404040',
      })),
    };
    return this.saveMap(venueId, organizationId, mapData);
  }

  /**
   * Egress / circulation report for the active venue layout.
   * Optional `mapData` analyzes an unsaved editor draft.
   */
  async getEgressReport(
    venueId: string,
    organizationId: string,
    opts?: { mapData?: SeatMapData; format?: 'json' | 'csv' | 'pdf' }
  ): Promise<
    | { format: 'json'; report: EgressReport; filename: string }
    | { format: 'csv'; csv: string; filename: string; report: EgressReport }
    | { format: 'pdf'; pdf: Buffer; filename: string; report: EgressReport }
  > {
    const current = await this.getActiveLayout(venueId, organizationId);
    const mapData = opts?.mapData ?? (current.layout.mapData as SeatMapData);
    if (!mapData?.sections?.length) {
      throw new BadRequestException('El venue no tiene mapa con secciones.');
    }
    const venueName = current.venue?.name ?? 'venue';
    const report = buildEgressReport(mapData, { venueName });
    if (opts?.format === 'csv') {
      return {
        format: 'csv',
        csv: egressReportCsv(report),
        filename: egressReportFilename(venueName),
        report,
      };
    }
    if (opts?.format === 'pdf') {
      const pdf = await buildEgressPdfBuffer(report);
      return {
        format: 'pdf',
        pdf,
        filename: egressPdfFilename(venueName),
        report,
      };
    }
    return { format: 'json', report, filename: egressReportFilename(venueName) };
  }

  /**
   * Org-wide egress health: one summary row per venue with an active layout.
   */
  /**
   * El cálculo de salida recorre todas las butacas de todos los recintos (≈18 s con 57 mil butacas): se guarda
   * por organización y solo se rehace cuando cambia algún plano activo o un recinto.
   */
  private readonly egressOverviewCache = new Map<
    string,
    {
      key: string;
      at: number;
      value: Awaited<ReturnType<VenueLayoutService['computeEgressOverview']>>;
    }
  >();

  async getEgressOverview(
    organizationId: string
  ): Promise<Awaited<ReturnType<VenueLayoutService['computeEgressOverview']>>> {
    const stamps = await this.prisma.venue.findMany({
      where: { organizationId },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        updatedAt: true,
        layouts: {
          where: { isActive: true },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { id: true, updatedAt: true },
        },
      },
    });
    const key = stamps
      .map((venue) => {
        const layout = venue.layouts[0];
        return `${venue.id}:${venue.updatedAt.getTime()}:${layout?.id ?? '-'}:${layout?.updatedAt.getTime() ?? 0}`;
      })
      .join('|');
    const hit = this.egressOverviewCache.get(organizationId);
    // Además vence a los 30 minutos, por si un guardado de butacas no movió la fecha del plano.
    if (hit && hit.key === key && Date.now() - hit.at < 30 * 60_000) return hit.value;
    const value = await this.computeEgressOverview(organizationId);
    this.egressOverviewCache.set(organizationId, { key, at: Date.now(), value });
    return value;
  }

  private async computeEgressOverview(organizationId: string): Promise<{
    generatedAt: string;
    venues: Array<EgressReportSummaryRow & { venueId: string; layoutId: string | null }>;
    counts: { ok: number; warn: number; critical: number; noNetwork: number; empty: number };
  }> {
    const venues = await this.prisma.venue.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
      include: {
        layouts: {
          where: { isActive: true },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          include: {
            sections: {
              include: { seats: { include: { row: true } } },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });

    const rows: Array<EgressReportSummaryRow & { venueId: string; layoutId: string | null }> = [];

    for (const venue of venues) {
      const layout = venue.layouts[0];
      if (!layout) {
        rows.push({
          venueId: venue.id,
          layoutId: null,
          venueName: venue.name,
          hasNetwork: false,
          sections: 0,
          unreachable: 0,
          seatsWithPath: 0,
          seatsWithoutPath: 0,
          clearanceMinutes: null,
          maxPathLength: null,
          avgPathLength: null,
          topBottleneckUtilization: null,
          topBottleneckKind: null,
          status: 'empty',
          statusReason: 'Sin layout activo',
        });
        continue;
      }

      let mapData: SeatMapData;
      try {
        mapData = this.layoutToMapData(layout);
      } catch (err) {
        this.logger.warn(`Egress overview map parse failed for venue ${venue.id}: ${String(err)}`);
        rows.push({
          venueId: venue.id,
          layoutId: layout.id,
          venueName: venue.name,
          hasNetwork: false,
          sections: 0,
          unreachable: 0,
          seatsWithPath: 0,
          seatsWithoutPath: 0,
          clearanceMinutes: null,
          maxPathLength: null,
          avgPathLength: null,
          topBottleneckUtilization: null,
          topBottleneckKind: null,
          status: 'empty',
          statusReason: 'Error al leer mapa',
        });
        continue;
      }

      if (!mapData.sections?.length) {
        rows.push({
          venueId: venue.id,
          layoutId: layout.id,
          venueName: venue.name,
          hasNetwork: false,
          sections: 0,
          unreachable: 0,
          seatsWithPath: 0,
          seatsWithoutPath: 0,
          clearanceMinutes: null,
          maxPathLength: null,
          avgPathLength: null,
          topBottleneckUtilization: null,
          topBottleneckKind: null,
          status: 'empty',
          statusReason: 'Mapa vacío',
        });
        continue;
      }

      try {
        const report = buildEgressReport(mapData, { venueName: venue.name });
        const summary = summarizeEgressReport(report);
        rows.push({ ...summary, venueId: venue.id, layoutId: layout.id });
      } catch (err) {
        this.logger.warn(`Egress overview failed for venue ${venue.id}: ${String(err)}`);
        rows.push({
          venueId: venue.id,
          layoutId: layout.id,
          venueName: venue.name,
          hasNetwork: false,
          sections: mapData.sections.length,
          unreachable: 0,
          seatsWithPath: 0,
          seatsWithoutPath: 0,
          clearanceMinutes: null,
          maxPathLength: null,
          avgPathLength: null,
          topBottleneckUtilization: null,
          topBottleneckKind: null,
          status: 'empty',
          statusReason: 'Error al analizar',
        });
      }
    }

    const counts = {
      ok: rows.filter((r) => r.status === 'ok').length,
      warn: rows.filter((r) => r.status === 'warn').length,
      critical: rows.filter((r) => r.status === 'critical').length,
      noNetwork: rows.filter((r) => r.status === 'no-network').length,
      empty: rows.filter((r) => r.status === 'empty').length,
    };

    return { generatedAt: new Date().toISOString(), venues: rows, counts };
  }

  async exportEgressOverviewCsv(
    organizationId: string
  ): Promise<{ csv: string; filename: string }> {
    const overview = await this.getEgressOverview(organizationId);
    const day = new Date().toISOString().slice(0, 10);
    return {
      csv: egressOverviewCsv(overview.venues),
      filename: `egress-overview-${day}.csv`,
    };
  }

  async publishToEvent(
    eventId: string,
    organizationId: string,
    opts?: { confirmaRetiro?: boolean; userId?: string }
  ) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId },
      include: {
        venue: {
          include: {
            layouts: {
              where: { isActive: true },
              orderBy: { updatedAt: 'desc' },
              take: 1,
              include: {
                sections: {
                  orderBy: { sortOrder: 'asc' },
                  include: { seats: { include: { row: true } } },
                },
              },
            },
          },
        },
        seatMap: true,
        offers: true,
      },
    });
    if (!event) throw new NotFoundException('Event not found');

    const layout = event.venue.layouts[0];
    if (!layout?.sections.length) {
      throw new BadRequestException(
        'El venue no tiene mapa con asientos. Guarda el layout primero.'
      );
    }

    const snapshotData = this.layoutToMapData(layout);
    const validation = validateGeometry(resolveGeometry(normalizeSeatMap(snapshotData)));
    const errors = validation.issues.filter((i) => i.severity === 'error');
    if (errors.length) {
      throw new BadRequestException({
        message: 'No se puede publicar el evento: el mapa tiene errores de geometría.',
        issues: errors.slice(0, 12),
      });
    }

    const totalSeats = snapshotData.sections.reduce((n, s) => n + s.seats.length, 0);
    if (totalSeats === 0) throw new BadRequestException('No hay asientos en el mapa');

    const result = await this.prisma.$transaction(async (tx) => {
      const vigente = await this.bloqueaPlano(tx, layout.id, 'publicar');
      if (event.seatMap) {
        await tx.eventSeatMap.update({
          where: { id: event.seatMap.id },
          data: {
            snapshotData: snapshotData as object,
            layoutId: layout.id,
            publishedAt: new Date(),
          },
        });
      } else {
        await tx.eventSeatMap.create({
          data: { eventId, layoutId: layout.id, snapshotData: snapshotData as object },
        });
      }

      // Las zonas como estaban publicadas: dicen qué boletos sin butaca son generales de una zona de pie y cuáles
      // quedaron sueltos de una zona numerada.
      const publicadas =
        (event.seatMap?.snapshotData as unknown as SeatMapData | null)?.sections ?? [];
      const dePie = layout.sections.filter((s) => !s.seats.length).map((s) => s.slug);
      const numeradasAntes = new Set(publicadas.filter((s) => s.seats?.length).map((s) => s.slug));
      const conservar = dePie.filter((slug) => !numeradasAntes.has(slug));

      const impresoHoy = new Map(
        layout.sections.flatMap((section) =>
          section.seats.map((seat) => [
            seat.id,
            [section.name, ...Object.values(lugarImpreso(seat))].join('|'),
          ])
        )
      );

      // Solo lo libre se vuelve a generar; de lo libre, los generales de una zona de pie que sigue se quedan (publicar no
      // los vuelve a crear). Primero se borra y DESPUÉS se mira qué quedó: un apartado que entra a la vez espera aquí o
      // sobrevive al borrado.
      // Lo que sobraba por cupo en una zona que deja de ser de pie vuelve a ser libre, y se va con ella.
      const sobrantesIdos = {
        eventId,
        status: TicketStatus.BLOCKED,
        offer: { zone: { notIn: conservar } },
        ...SOBRA_POR_CUPO,
      };
      await tx.ticket.updateMany({
        where: sobrantesIdos,
        data: { status: TicketStatus.AVAILABLE },
      });
      await tx.inventoryBlock.deleteMany({
        where: {
          eventId,
          category: SOBRA_CUPO,
          ticket: { status: TicketStatus.AVAILABLE, offer: { zone: { notIn: conservar } } },
        },
      });
      await tx.ticket.deleteMany({
        where: {
          eventId,
          status: TicketStatus.AVAILABLE,
          OR: [{ seatId: { not: null } }, { offer: { zone: { notIn: conservar } } }],
        },
      });

      // Un vendido (o bloqueado) que se quedó sin butaca conserva impreso su lugar: recupera esa butaca, o el mismo
      // lugar se volvería a vender. Un apartado no: su apartado se borró con la butaca y se quedaría atorado.
      const sueltos = await tx.ticket.findMany({
        where: {
          eventId,
          seatId: null,
          status: { notIn: [...BOLETO_SIN_DUENO, TicketStatus.HELD] },
          row: { not: null },
        },
        select: { id: true, section: true, row: true, seatNumber: true },
      });
      if (sueltos.length) {
        const butacaDe = new Map([...impresoHoy].map(([seatId, impreso]) => [impreso, seatId]));
        const conBoleto = new Set(
          (
            await tx.ticket.findMany({
              where: { eventId, seatId: { not: null } },
              select: { seatId: true },
            })
          ).map((t) => t.seatId)
        );
        for (const t of sueltos) {
          const seatId = butacaDe.get([t.section, t.row, t.seatNumber].join('|'));
          if (!seatId || conBoleto.has(seatId)) continue;
          await tx.ticket.update({ where: { id: t.id }, data: { seatId } });
          await tx.inventoryBlock.updateMany({
            where: { ticketId: t.id, releasedAt: null },
            data: { seatId },
          });
          conBoleto.add(seatId);
        }
      }

      // Se van las zonas de pie que ya no lo son y cualquier zona que el plano nuevo no trae.
      const zonasDelPlano = new Set(layout.sections.map((s) => s.slug));
      await assertPlanoConservaLoEnUso(
        tx,
        eventId,
        new Set(layout.sections.flatMap((s) => s.seats.map((seat) => seat.id))),
        publicadas.length
          ? {
              in: publicadas
                .map((s) => ({ slug: s.slug ?? '', dePie: !s.seats?.length }))
                .filter((s) => !zonasDelPlano.has(s.slug) || (s.dePie && !dePie.includes(s.slug)))
                .map((s) => s.slug),
            }
          : { notIn: [...zonasDelPlano] }
      );

      // Los boletos que sobreviven al republicado (vendidos, usados, apartados y
      // bloqueados) siguen ocupando su butaca: `@@unique([eventId, seatId])`
      // rechazaría crear otra unidad para la misma. Se saltan.
      const survivors = await tx.ticket.findMany({
        where: { eventId, seatId: { not: null } },
        select: { seatId: true, status: true, section: true, row: true, seatNumber: true },
      });
      const occupiedSeatIds = new Set(survivors.map((t) => t.seatId as string));

      // Boletos en uso cuya butaca cambió de zona o de etiqueta: el lugar que llevan impreso no se le da a otra.
      const tomados = new Map<string, LugarEnUso>();
      for (const t of survivors) {
        if (BOLETO_SIN_DUENO.includes(t.status) || t.status === TicketStatus.BLOCKED) continue;
        const impreso = [t.section, t.row, t.seatNumber].join('|');
        if (impresoHoy.get(t.seatId as string) === impreso) continue;
        tomados.set(impreso, {
          seatId: t.seatId,
          label: `${t.section} ${t.row}-${t.seatNumber}`,
          estado: estadoDeBoleto(t.status),
          eventId,
        });
      }
      const repetidos: LugarEnUso[] = [];

      const offersBySection: Record<string, string> = {};
      const keepZones: string[] = [];
      // El cupo se lee ya con el plano tomado: alguien pudo bajarlo mientras se preparaba la publicación.
      const cupoDelPlano = cuposGuardados(
        await tx.section.findMany({
          where: { layoutId: layout.id },
          select: { id: true, slug: true, metadata: true },
        }),
        vigente
      );
      const movidos: CupoMovido[] = [];
      const porContar: { offerId: string; butacas: number; slug: string }[] = [];

      // Los precios se leen ya con el plano tomado. Una zona escrita con el nombre de una sección es esa sección.
      const ofertas = (
        await tx.offer.findMany({
          where: { eventId },
          select: {
            id: true,
            name: true,
            zone: true,
            basePrice: true,
            isAvailable: true,
            _count: { select: { tickets: true } },
          },
        })
      ).map((o) => ({ ...o, precio: Number(o.basePrice) }));
      const porNombre = ofertasPorNombre(
        layout.sections,
        // Las que ya tienen boletos o están cerradas no se mueven; sí cuentan como «ya tiene la suya».
        ofertas.map((o) => (o.isAvailable && !o._count.tickets ? o : { ...o, precio: 0 }))
      );
      for (const [zone, id] of porNombre) {
        await tx.offer.update({ where: { id }, data: { zone } });
      }
      const aLaVenta = ofertas.filter((o) => o.isAvailable && o.precio > 0).map((o) => o.precio);
      const escritos = aLaVenta.length
        ? aLaVenta
        : [Number(event.minPrice), Number(event.maxPrice)];
      const conOferta = new Set([...ofertas.map((o) => o.zone), ...porNombre.keys()]);

      for (const section of layout.sections) {
        const slug = section.slug;
        keepZones.push(slug);
        const price = precioDeSeccionNueva(section.seats[0]?.tier ?? 'standard', escritos);
        if (price == null && !conOferta.has(slug)) {
          throw new BadRequestException(`Falta el precio de «${section.name}».`);
        }
        const qty = section.seats.length;

        const offer = await tx.offer.upsert({
          where: { eventId_zone: { eventId, zone: slug } },
          create: {
            eventId,
            name: section.name,
            zone: slug,
            basePrice: new Decimal(price ?? 0),
            totalQuantity: qty,
            remainingQuantity: qty,
            soldQuantity: 0,
            holdQuantity: 0,
            startDate: new Date(),
            endDate: event.startsAt,
            isAvailable: true,
          },
          // El precio de una zona que ya existe es el que le puso el promotor a esta fecha: publicar
          // (o volver a publicar) no lo regresa al precio por categoría del plano.
          update: {
            name: section.name,
            totalQuantity: qty,
            remainingQuantity: qty,
            isAvailable: true,
          },
        });
        offersBySection[section.id] = offer.id;
        porContar.push({ offerId: offer.id, butacas: qty, slug });

        // Lo bloqueado no se ha vendido: toma la oferta y el lugar impreso de donde hoy está su butaca (con la de antes
        // no se podría vender al desbloquearlo). Lo apartado y lo vendido conservan lo suyo, que es lo que se aceptó.
        const bloqueados = await tx.ticket.findMany({
          where: { eventId, status: TicketStatus.BLOCKED, seat: { sectionId: section.id } },
          select: {
            id: true,
            seatId: true,
            offerId: true,
            section: true,
            row: true,
            seatNumber: true,
          },
        });
        const butacas = new Map(section.seats.map((seat) => [seat.id, seat]));
        for (const t of bloqueados) {
          const seat = butacas.get(t.seatId as string);
          if (!seat) continue;
          const lugar = { section: section.name, ...lugarImpreso(seat) };
          if (
            t.offerId === offer.id &&
            impresoHoy.get(seat.id) === [t.section, t.row, t.seatNumber].join('|')
          ) {
            continue;
          }
          const ajeno = tomados.get([lugar.section, lugar.row, lugar.seatNumber].join('|'));
          if (ajeno) repetidos.push(ajeno);
          await tx.ticket.update({ where: { id: t.id }, data: { offerId: offer.id, ...lugar } });
        }

        for (const seat of section.seats) {
          if (occupiedSeatIds.has(seat.id)) continue;
          const { row, seatNumber } = lugarImpreso(seat);
          const mismo = tomados.get([section.name, row, seatNumber].join('|'));
          if (mismo) repetidos.push(mismo);
          await tx.ticket.create({
            data: {
              code: generateTicketCode(),
              eventId,
              offerId: offer.id,
              status: TicketStatus.AVAILABLE,
              seatId: seat.id,
              seatNumber,
              row,
              section: section.name,
            },
          });
        }
      }

      // `totalQuantity` es el aforo físico de la zona (en una de pie, los generales que ya tiene: publicar no los
      // genera). Disponible, como en el resto del sistema: apartar y bloquear no descuentan; cobrar sí. Se cuenta al
      // final, cuando lo bloqueado ya está en su zona.
      for (const { offerId, butacas, slug } of porContar) {
        // Zona de pie: lo que no cabe en su cupo no está a la venta.
        const cupo = cupoDelPlano.get(slug);
        if (!butacas && cupo != null) {
          const oferta = await tx.offer.findUniqueOrThrow({
            where: { id: offerId },
            select: { id: true, eventId: true, name: true },
          });
          const movido = await ajustarCupoDePie(tx, oferta, cupo, opts?.userId ?? 'plano');
          movidos.push({
            eventId,
            evento: event.title,
            zona: slug,
            nombre: oferta.name,
            cupo,
            ...movido,
          });
        }
        const fuera = await tx.inventoryBlock.count({
          where: { category: SOBRA_CUPO, releasedAt: null, ticket: { offerId } },
        });
        await tx.offer.update({
          where: { id: offerId },
          data: {
            totalQuantity: butacas || (await tx.ticket.count({ where: { offerId } })) - fuera,
            remainingQuantity:
              (await tx.ticket.count({ where: { offerId, status: { in: SIN_VENDER } } })) - fuera,
          },
        });
      }
      this.exigeConfirmacion(movidos, opts?.confirmaRetiro);
      if (repetidos.length) {
        throw planoQuitaLugaresEnUso(
          repetidos,
          'El plano nuevo le da a otra butaca el lugar de un boleto vendido o apartado'
        );
      }

      // Hide orphan offers left from previous layouts (old a/b/c zones, etc.)
      await tx.offer.updateMany({
        where: {
          eventId,
          zone: { notIn: keepZones },
          isAvailable: true,
          tickets: { none: { status: TicketStatus.HELD } },
        },
        data: { isAvailable: false },
      });
      // Una zona que ya no está pero tiene apartados sigue viva para que se puedan pagar; solo le quedan esos.
      const conApartados = await tx.offer.findMany({
        where: {
          eventId,
          zone: { notIn: keepZones },
          tickets: { some: { status: TicketStatus.HELD } },
        },
        select: { id: true },
      });
      for (const { id } of conApartados) {
        await tx.offer.update({
          where: { id },
          data: {
            remainingQuantity: await tx.ticket.count({
              where: { offerId: id, status: { in: SIN_VENDER } },
            }),
          },
        });
      }

      await syncEventPriceRange(tx, eventId);
      const updatedEvent = await tx.event.update({
        where: { id: eventId },
        data: {
          status: EventStatus.SCHEDULED,
          publishedAt: new Date(),
          totalCapacity: totalSeats,
          metadata: {
            ...((event.metadata as object) ?? {}),
            publishedWithLayout: layout.id,
            publishedAt: new Date().toISOString(),
          },
        },
      });

      return { event: updatedEvent, totalSeats, sections: layout.sections.length, movidos };
    });
    await this.anotaCupos(result.movidos, organizationId, opts?.userId);

    const meta = (event.metadata as Record<string, unknown>) ?? {};
    const channelAlloc = meta.channelAllocation ?? meta.channels;
    if (channelAlloc) {
      try {
        await this.channels.allocateInventoryToChannels(eventId, result.totalSeats);
      } catch (e) {
        this.logger.warn(`Channel inventory allocation skipped: ${(e as Error).message}`);
      }
    }

    this.logger.log(`Published event ${eventId}: ${result.totalSeats} tickets`);
    return result;
  }
}
