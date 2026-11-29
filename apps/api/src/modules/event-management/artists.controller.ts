import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ArtistsService } from './artists.service';

/** Catálogo de artistas de la organización (admin). La página pública está en discovery. */
@ApiTags('Artists')
@Controller('artists')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class ArtistsController {
  constructor(private artists: ArtistsService) {}

  @Get()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Artistas de la organización con sus fechas' })
  list(@CurrentUser('organizationId') orgId: string, @Query('q') q?: string) {
    return this.artists.list(orgId, q);
  }

  @Post()
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Dar de alta un artista' })
  create(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.artists.create(orgId, body, actorId);
  }

  @Patch(':id')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Editar artista (el enlace público no cambia)' })
  update(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.artists.update(orgId, id, body, actorId);
  }

  @Delete(':id')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Borrar artista sin eventos' })
  remove(
    @CurrentUser('organizationId') orgId: string,
    @CurrentUser('sub') actorId: string,
    @Param('id') id: string
  ) {
    return this.artists.remove(orgId, id, actorId);
  }
}
