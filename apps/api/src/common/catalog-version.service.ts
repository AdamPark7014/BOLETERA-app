import { Injectable } from '@nestjs/common';
import { PrismaService } from '../modules/prisma/prisma.service';
import { RedisService } from './redis.service';

/** Más que cualquier caché que dependa de la versión. */
const VERSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const ALL_KEY = 'catalog:version:all';
const orgKey = (organizationId: string) => `catalog:version:org:${organizationId}`;

/**
 * Versión de lo que la tienda anuncia: precios, venta (estado, inicio y fin) y fechas. Las cachés de lectura la llevan
 * en su llave, así un cambio las deja sin efecto sin esperar a que venzan. Hay una por tienda (la cartelera, la portada,
 * la búsqueda y las otras fechas de una ficha mezclan varios eventos) y una general para lo que afecta a todas.
 *
 * Vive en Redis (la comparten las instancias del API) y además en memoria, para que sin Redis el cambio se vea igual en
 * este proceso. Las marcas se llaman DESPUÉS de guardar en la base: antes, una lectura podría guardar el dato viejo con
 * la versión nueva. Las peticiones del personal ya las marca `CatalogChangeInterceptor`; hace falta llamarlas a mano
 * solo en cambios que no entran por HTTP.
 */
@Injectable()
export class CatalogVersionService {
  private readonly local = new Map<string, number>();

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService
  ) {}

  /** Cambió el precio, la venta o la fecha de este evento. */
  async markEventChanged(eventId: string): Promise<void> {
    const event = await this.prisma.event
      .findUnique({ where: { id: eventId }, select: { organizationId: true } })
      .catch(() => null);
    // Borrado o base sin responder: no se sabe de quién era, así que se invalida todo.
    return event ? this.markOrganizationChanged(event.organizationId) : this.markAllChanged();
  }

  /** Cambió algo de un organizador que toca sus precios (cargo por servicio, reglas de cobro). */
  markOrganizationChanged(organizationId: string): Promise<void> {
    return this.bump(orgKey(organizationId));
  }

  /** Cambió una regla de plataforma, o no se sabe a quién afecta. */
  markAllChanged(): Promise<void> {
    return this.bump(ALL_KEY);
  }

  /** Sello vigente de una tienda: cambia cuando cambia algo suyo o algo general. */
  async stamp(organizationId: string): Promise<string> {
    const parts = await Promise.all(
      [ALL_KEY, orgKey(organizationId)].map(
        async (key) => `${(await this.redis.get(key)) ?? 0}.${this.local.get(key) ?? 0}`
      )
    );
    return parts.join('-');
  }

  private async bump(key: string): Promise<void> {
    this.local.set(key, (this.local.get(key) ?? 0) + 1);
    await this.redis.incrementWithTtl(key, 1, VERSION_TTL_SECONDS);
  }
}
