import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { actorOf, posOrgScope } from './taquilla-pos.controller';
import { VentaDeCajaService, type AnotarVentaDto } from './venta-de-caja.service';
import { DevolverVentaDto, RegistrarDevolucionDto } from './venta-de-caja.dto';

type JwtUser = { sub: string; role?: string; organizationId?: string | null };

const quien = (user: JwtUser) => ({ userId: user.sub, actorId: actorOf(user), role: user.role });

@ApiTags('Taquilla / POS')
@ApiBearerAuth()
@Controller('taquilla/ventas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'PROMOTER',
  'ADMIN',
  'SUPER_ADMIN'
)
export class VentaDeCajaController {
  constructor(private ventas: VentaDeCajaService) {}

  @Get()
  @ApiOperation({ summary: 'Ventas de un turno con su estado (para el corte)' })
  lista(@Request() req: { user: JwtUser }, @Query('sessionId') sessionId: string) {
    return this.ventas.lista(sessionId, posOrgScope(req.user), quien(req.user));
  }

  @Get(':clientSaleId')
  @ApiOperation({ summary: 'Estado de una venta de caja por su clave' })
  ver(
    @Request() req: { user: JwtUser },
    @Param('clientSaleId') clientSaleId: string,
    @Query('terminalId') terminalId: string
  ) {
    return this.ventas.ver(clientSaleId, terminalId, posOrgScope(req.user));
  }

  @Post(':clientSaleId/anotar')
  @ApiOperation({ summary: 'La terminal ya cobró: anotar la venta antes de registrarla' })
  anotar(
    @Request() req: { user: JwtUser },
    @Param('clientSaleId') clientSaleId: string,
    @Body() data: AnotarVentaDto
  ) {
    return this.ventas.anotar(clientSaleId, data, posOrgScope(req.user), quien(req.user));
  }

  @Post(':clientSaleId/devolver')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @ApiOperation({ summary: 'El dinero de una venta sin boletos se devolvió' })
  devolver(
    @Request() req: { user: JwtUser },
    @Param('clientSaleId') clientSaleId: string,
    @Body() data: DevolverVentaDto
  ) {
    return this.ventas.devolver(clientSaleId, data, posOrgScope(req.user), quien(req.user));
  }

  @Post(':clientSaleId/registrar')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @ApiOperation({ summary: 'El gerente registra las devoluciones anotadas sin conexión' })
  registrar(
    @Request() req: { user: JwtUser },
    @Param('clientSaleId') clientSaleId: string,
    @Body() data: RegistrarDevolucionDto
  ) {
    return this.ventas.registrar(clientSaleId, data, posOrgScope(req.user), quien(req.user));
  }
}
