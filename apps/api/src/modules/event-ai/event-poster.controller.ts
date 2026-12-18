import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { EventAiService } from './event-ai.service';
import { postersDir } from './event-poster';

const FILE_RE = /^[a-z0-9]+-(poster|banner)-[a-z0-9]+\.jpg$/i;

/** Arte de los eventos: público para leer (va en la tienda y en redes), con sesión para rehacer. */
@ApiTags('Event AI')
@Controller()
export class EventPosterController {
  constructor(private readonly service: EventAiService) {}

  @Get('media/posters/:file')
  // Sin límite de peticiones: la lista de eventos del panel pide decenas de portadas a la vez y el límite por
  // ráfaga devolvía 429, así que muchas salían rotas (18-12-2026). Leer un archivo ya validado es barato.
  @SkipThrottle({ burst: true, default: true })
  @ApiOperation({ summary: 'Imagen del póster o la portada de un evento' })
  file(@Param('file') file: string, @Res() res: Response) {
    if (!FILE_RE.test(file)) throw new NotFoundException();
    const path = join(postersDir(), file);
    if (!existsSync(path)) throw new NotFoundException();
    res.setHeader('Content-Type', 'image/jpeg');
    // El nombre lleva su marca de tiempo: un arte nuevo es otro archivo, así que se puede guardar un año.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    createReadStream(path).pipe(res);
  }

  @Post('events/ai/:id/poster')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rehacer el arte del evento (con cartel opcional)' })
  async regenerate(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Body()
    body: {
      poster?: { data: string; mediaType: string };
      photo?: { data: string; mediaType: string };
    }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const notes = await this.service.generateArt(orgId, [id], body?.poster, true, body?.photo);
    if (notes.some((n) => n.startsWith('No se encontró')))
      throw new NotFoundException('Evento no encontrado');
    return { ok: notes.length === 0, notes };
  }
}
