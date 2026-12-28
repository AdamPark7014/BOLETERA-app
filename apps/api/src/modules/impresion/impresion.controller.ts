import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { posOrgScope } from '../taquilla-pos/taquilla-pos.controller';
import { CrearImpresoraDto, EditarImpresoraDto, ImprimirDto, ResultadoDto } from './impresion.dto';
import { ImpresionService, type Quien } from './impresion.service';

type JwtUser = { sub: string; role?: string; organizationId?: string | null };

/** Dar de alta o cambiar impresoras: quien administra la taquilla, no cualquier cajero. */
export const ROLES_DE_IMPRESORAS = [
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
] as const;

const quien = (u: JwtUser): Quien => ({
  userId: u.sub,
  soloSusVentas: u.role === 'VENUE_MANAGER',
});

function org(user: JwtUser): string {
  const id = posOrgScope(user);
  if (!id) throw new ForbiddenException('Sin organización válida');
  return id;
}

@ApiTags('Taquilla / Impresión')
@ApiBearerAuth()
@Controller('taquilla/impresion')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TAQUILLA', 'TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN')
export class ImpresionController {
  constructor(private impresion: ImpresionService) {}

  @Get('perfiles')
  @ApiOperation({ summary: 'Tipos de impresora que se pueden dar de alta' })
  perfiles() {
    return this.impresion.perfiles();
  }

  @Get('impresoras')
  @ApiOperation({ summary: 'Impresoras de la organización' })
  impresoras(@Request() req: { user: JwtUser }) {
    return this.impresion.impresoras(org(req.user));
  }

  @Post('impresoras')
  @Roles(...ROLES_DE_IMPRESORAS)
  @ApiOperation({ summary: 'Dar de alta una impresora' })
  crear(@Request() req: { user: JwtUser }, @Body() dto: CrearImpresoraDto) {
    return this.impresion.crear(org(req.user), req.user.sub, dto);
  }

  @Patch('impresoras/:id')
  @Roles(...ROLES_DE_IMPRESORAS)
  @ApiOperation({ summary: 'Cambiar una impresora' })
  editar(
    @Request() req: { user: JwtUser },
    @Param('id') id: string,
    @Body() dto: EditarImpresoraDto
  ) {
    return this.impresion.editar(org(req.user), req.user.sub, id, dto);
  }

  @Delete('impresoras/:id')
  @Roles(...ROLES_DE_IMPRESORAS)
  @ApiOperation({ summary: 'Quitar una impresora' })
  borrar(@Request() req: { user: JwtUser }, @Param('id') id: string) {
    return this.impresion.borrar(org(req.user), req.user.sub, id);
  }

  @Get('trabajos')
  @ApiOperation({ summary: 'Lo que ya se imprimió de una venta' })
  historial(@Request() req: { user: JwtUser }, @Query('orderId') orderId: string) {
    return this.impresion.historial(org(req.user), quien(req.user), String(orderId ?? ''));
  }

  @Post('trabajos')
  @ApiOperation({ summary: 'Preparar una impresión: devuelve los bytes para la impresora' })
  imprimir(@Request() req: { user: JwtUser }, @Body() dto: ImprimirDto) {
    return this.impresion.imprimir(org(req.user), quien(req.user), dto);
  }

  @Post('trabajos/:id/resultado')
  @ApiOperation({ summary: 'Cómo acabó la impresión' })
  resultado(@Request() req: { user: JwtUser }, @Param('id') id: string, @Body() dto: ResultadoDto) {
    return this.impresion.resultado(org(req.user), quien(req.user), id, dto);
  }
}
