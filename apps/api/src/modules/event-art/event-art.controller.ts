import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { createReadStream } from 'node:fs';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { readSource, resolveArtFile } from './art-store';
import { saveUploadedImage } from './external-image';
import { ImageRejected } from './image-io';
import { EventArtService, decodeUpload, type ArtUpload } from './event-art.service';

/** Arte de los eventos: imágenes públicas (van en la tienda, las apps y los correos) y panel con sesión. */
@ApiTags('Event Art')
@Controller()
export class EventArtController {
  constructor(private readonly art: EventArtService) {}

  @Get('media/art/:set/:file')
  // Se piden muchas imágenes a la vez (listas, tarjetas): leer un archivo ya validado es barato.
  @SkipThrottle({ burst: true, default: true })
  @ApiOperation({
    summary: 'Imagen del arte de un evento o artista (formato, ancho y tipo por URL)',
  })
  async file(
    @Param('set') set: string,
    @Param('file') file: string,
    @Query('w') w: string | undefined,
    @Res() res: Response
  ) {
    const width = w === undefined || w === '' ? undefined : Number(w);
    if (width !== undefined && !Number.isInteger(width)) throw new NotFoundException();
    const served = await resolveArtFile(set, file, width);
    if (!served) throw new NotFoundException();
    res.setHeader('Content-Type', served.contentType);
    // Cada juego es una carpeta nueva: lo servido nunca cambia, así que se guarda un año.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    createReadStream(served.path).pipe(res);
  }

  @Post('admin/media/images')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Subir la foto de un artista, el logo o una imagen del sitio: devuelve la ruta que se guarda',
  })
  async uploadImage(
    @CurrentUser('role') role: string,
    @Body() body?: { use?: string; mediaType?: string; data?: string }
  ) {
    const use = body?.use;
    if (use !== 'artista' && use !== 'logo' && use !== 'sitio')
      throw new BadRequestException(
        'Indica si es la foto de un artista, el logo o una imagen del sitio.'
      );
    if (use !== 'artista' && role !== 'ADMIN' && role !== 'SUPER_ADMIN')
      throw new ForbiddenException(
        'Solo un administrador cambia el logo y las imágenes del sitio.'
      );
    const buffer =
      typeof body?.data === 'string'
        ? decodeUpload({ mediaType: String(body.mediaType ?? ''), data: body.data } as ArtUpload)
        : null;
    if (!buffer) throw new BadRequestException('La imagen debe ser JPG, PNG o WebP.');
    try {
      return { url: await saveUploadedImage(buffer, use) };
    } catch (error) {
      if (error instanceof ImageRejected) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('events/:id/artwork')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Arte actual del evento (formatos, punto focal, origen y crédito)' })
  async current(@CurrentUser('organizationId') orgId: string, @Param('id') id: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const artwork = await this.art.artworkOf(orgId, id);
    if (artwork === undefined) throw new NotFoundException('Evento no encontrado');
    return { artwork };
  }

  @Get('events/:id/artwork/source')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({
    summary: 'La foto original del arte (reducida a 1280 px) para mover el punto focal en el panel',
  })
  async sourceImage(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Res() res: Response
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const artwork = await this.art.artworkOf(orgId, id);
    if (artwork === undefined) throw new NotFoundException('Evento no encontrado');
    const original = artwork ? await readSource(artwork.id) : null;
    if (!original) throw new NotFoundException('Este evento no tiene foto original guardada');
    const sharp = (await import('sharp')).default;
    const body = await sharp(original)
      .resize({ width: 1280, withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(body);
  }

  @Post('events/artwork/preview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Opciones de foto para un evento que aún no existe (pantalla «Crear evento»)',
  })
  async preview(
    @CurrentUser('organizationId') orgId: string,
    @Body() body?: { title?: string; headliner?: string; category?: string; name?: string }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    if (title.length < 2) throw new BadRequestException('Escribe el título del evento.');
    const found = await this.art.searchForDraft({
      title,
      headliner: typeof body?.headliner === 'string' ? body.headliner : undefined,
      category: typeof body?.category === 'string' ? body.category : undefined,
      name: typeof body?.name === 'string' ? body.name : undefined,
    });
    return { candidates: found.views, notes: found.notes };
  }

  @Post('events/:id/artwork/search')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Buscar otras imágenes del artista o equipo («Buscar otra»)' })
  async search(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Body() body?: { name?: string }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const name = typeof body?.name === 'string' ? body.name : undefined;
    const found = await this.art.searchForEvent(orgId, id, name);
    if (!found) throw new NotFoundException('Evento no encontrado');
    return { candidates: found.views, notes: found.notes };
  }

  @Post('events/:id/artwork/apply')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Aplicar una opción de la búsqueda o la imagen que sube el promotor («Subir la mía»)',
  })
  async apply(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Body() body: { candidateId?: string; upload?: ArtUpload; confirmRights?: boolean }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const upload = body?.upload ? decodeUpload(body.upload) : null;
    if (body?.upload && !upload)
      throw new BadRequestException('La imagen debe ser JPG, PNG o WebP de hasta 8 MB.');
    if (!upload && !body?.candidateId)
      throw new BadRequestException('Indica candidateId o upload.');
    const result = await this.art.buildForEvent(orgId, id, {
      upload: upload ?? undefined,
      candidateId: upload ? undefined : body.candidateId,
      confirmRights: body?.confirmRights === true,
      force: true,
    });
    if (result.notes.some((n) => n.startsWith('No se encontró')))
      throw new NotFoundException('Evento no encontrado');
    const needsRights = result.notes.find((n) => n.startsWith('Falta confirmar el permiso'));
    if (needsRights) throw new BadRequestException(needsRights);
    return { ok: Boolean(result.artwork), artwork: result.artwork, notes: result.notes };
  }

  @Put('events/:id/artwork/focal')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Mover el punto focal: rehace los recortes con la misma imagen' })
  async focal(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Body() body: { x: number; y: number }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    if (!Number.isFinite(Number(body?.x)) || !Number.isFinite(Number(body?.y)))
      throw new BadRequestException('Indica x e y entre 0 y 1.');
    const result = await this.art.setFocal(orgId, id, { x: Number(body.x), y: Number(body.y) });
    if (result.notes.some((n) => n.startsWith('No se encontró')))
      throw new NotFoundException('Evento no encontrado');
    return { ok: Boolean(result.artwork), artwork: result.artwork, notes: result.notes };
  }

  @Post('events/:id/artwork/rebuild')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rehacer el arte desde cero (vuelve a buscar y a interpretar)' })
  async rebuild(@CurrentUser('organizationId') orgId: string, @Param('id') id: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const result = await this.art.buildForEvent(orgId, id, { force: true });
    if (result.notes.some((n) => n.startsWith('No se encontró')))
      throw new NotFoundException('Evento no encontrado');
    return { ok: Boolean(result.artwork), artwork: result.artwork, notes: result.notes };
  }
}
