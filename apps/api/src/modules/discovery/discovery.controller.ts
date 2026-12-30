import {
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { PUBLIC_READ_CACHE, ReadCacheService } from '../../common/read-cache.service';
import { ApiTags } from '@nestjs/swagger';
import { DiscoveryService } from './discovery.service';
import { TenantService } from '../tenant/tenant.service';
import { pickTenantHost } from '../tenant/tenant-host';

/**
 * Cartelera y ficha: un CDN puede juntar visitas unos segundos; el navegador y las apps preguntan cada vez (con ETag).
 * Sin `stale-while-revalidate`: servía el precio anterior hasta dos minutos después de cambiarlo.
 */

/** Solo parámetros de texto: `?q=a&q=b` llega como arreglo y se ignora. */
function textParams(query: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(query).filter((e): e is [string, string] => typeof e[1] === 'string')
  );
}

@ApiTags('Discovery')
@Controller('discovery')
export class DiscoveryController {
  constructor(
    private discovery: DiscoveryService,
    private tenant: TenantService,
    private readCache: ReadCacheService
  ) {}

  private withEtag<T>(res: Response, inm: string | undefined, body: T): T | void {
    if (!inm) return body;
    const etag = `"${this.readCache.etagFor(body)}"`;
    res.setHeader('ETag', etag);
    if (inm === etag) {
      res.status(304);
      return;
    }
    return body;
  }

  /** Portada: cada sección ya con su umbral; la que no llega va vacía o `null`. */
  @Get('home')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async home(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Query() query: Record<string, unknown>
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) throw new NotFoundException('Tenant not found');
    const { city } = textParams(query);
    const body = await this.discovery.home(org.id, city && city !== 'ALL' ? city : undefined);
    return this.withEtag(res, inm, body);
  }

  /** Funciones por día: `month=AAAA-MM` o `from`/`to`, con `city` y `category`. */
  @Get('calendar')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async calendar(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Query() query: Record<string, unknown>
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return [];
    const body = await this.discovery.calendar(org.id, textParams(query));
    return this.withEtag(res, inm, body);
  }

  /** Búsqueda con filtros, orden, páginas y conteo por opción. */
  @Get('search')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async search(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Query() query: Record<string, unknown>
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) throw new NotFoundException('Tenant not found');
    const body = await this.discovery.search(org.id, textParams(query));
    return this.withEtag(res, inm, body);
  }

  @Get('suggest')
  async suggest(
    @Headers() headers: Record<string, string>,
    @Query('q') q?: string,
    @Query('limit') limit?: string
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org || !q?.trim()) return [];
    return this.discovery.suggest({
      orgId: org.id,
      q,
      limit: limit ? parseInt(limit, 10) : 8,
    });
  }

  @Get('facets')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async facets(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return { cities: [], categories: [], genres: [] };
    const body = await this.discovery.facets(org.id);
    return this.withEtag(res, inm, body);
  }

  @Get('venues')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async venues(
    @Headers() headers: Record<string, string>,
    @Query('limit') limit?: string,
    @Query('city') city?: string
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return [];
    return this.discovery.listVenues({
      orgId: org.id,
      limit: limit ? parseInt(limit, 10) : undefined,
      city: city && city !== 'ALL' ? city : undefined,
    });
  }

  @Get('artists')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async artists(@Headers() headers: Record<string, string>, @Query('limit') limit?: string) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return [];
    return this.discovery.listArtists(org.id, limit ? parseInt(limit, 10) || 60 : 60);
  }

  @Get('artists/:slug')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async artistBySlug(@Headers() headers: Record<string, string>, @Param('slug') slug: string) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org?.id) throw new NotFoundException('Artist not found');
    return this.discovery.getArtistBySlug(slug, org.id);
  }

  @Get('points-of-sale')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async pointsOfSale(@Headers() headers: Record<string, string>) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return { cities: [] };
    return this.discovery.listPointsOfSale(org.id);
  }

  @Get('venues/:slug')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async venueBySlug(@Headers() headers: Record<string, string>, @Param('slug') slug: string) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return null;
    return this.discovery.getVenueBySlug(slug, org.id);
  }

  /** Plano de un recinto sin pasar por un evento. Público como `inventory/:eventId/map`. */
  @Get('plans/:layoutId')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  venuePlan(@Param('layoutId') layoutId: string) {
    return this.discovery.getVenuePlan(layoutId);
  }

  @Get('events')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async events(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Query('q') q?: string,
    @Query('city') city?: string,
    @Query('category') category?: string,
    @Query('venueSlug') venueSlug?: string,
    @Query('when') when?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('includePast') includePast?: string
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) return [];
    const body = await this.discovery.listEvents({
      orgId: org.id,
      q,
      city: city && city !== 'ALL' ? city : undefined,
      category: category && category !== 'ALL' ? category : undefined,
      venueSlug,
      when,
      from,
      to,
      limit: limit ? parseInt(limit, 10) : undefined,
      cursor,
      includePast: includePast === 'true' || includePast === '1',
    });
    return this.withEtag(res, inm, body);
  }

  @Get('events/:slug')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async getEvent(
    @Headers() headers: Record<string, string>,
    @Headers('if-none-match') inm: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Param('slug') slug: string
  ) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org?.id) throw new NotFoundException('Event not found');
    const body = await this.discovery.getBySlug(slug, org.id);
    return this.withEtag(res, inm, body);
  }

  @Get('site-content')
  @Header('Cache-Control', PUBLIC_READ_CACHE)
  async siteContent(@Headers() headers: Record<string, string>) {
    const org = await this.tenant.resolveByHost(pickTenantHost(headers));
    if (!org) {
      const { defaultSiteContent } = await import('@boletera/shared');
      return defaultSiteContent();
    }
    return this.discovery.getSiteContent(org.id);
  }
}
