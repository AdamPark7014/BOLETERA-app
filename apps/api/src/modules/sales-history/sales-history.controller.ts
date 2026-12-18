import { Body, Controller, Get, Header, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SalesHistoryService } from './sales-history.service';

/** Datos personales de compradores: solo administradores de la boletera, nunca promotores. */
@ApiTags('Sales history')
@Controller('sales-history')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@Roles('ADMIN', 'SUPER_ADMIN')
export class SalesHistoryController {
  constructor(private history: SalesHistoryService) {}

  @Get('buyers')
  @ApiOperation({ summary: 'Compradores del sistema anterior, de 50 en 50' })
  buyers(
    @CurrentUser('organizationId') orgId: string,
    @Query('q') q?: string,
    @Query('page') page?: string
  ) {
    const number = Number(page);
    return this.history.buyers(
      orgId,
      typeof q === 'string' ? q.slice(0, 120) : undefined,
      Number.isInteger(number) && number > 0 ? Math.min(number, 100_000) : 1
    );
  }

  @Get('mailing')
  @ApiOperation({ summary: 'Cuántos correos hay en la lista y cuántos no quieren publicidad' })
  mailing(@CurrentUser('organizationId') orgId: string) {
    return this.history.mailingSummary(orgId);
  }

  @Get('mailing.csv')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Lista de correo: solo la dirección, sin repetidos' })
  csv(@CurrentUser('organizationId') orgId: string, @CurrentUser('sub') userId: string) {
    return this.history.mailingCsv(orgId, userId);
  }

  @Get('promoters')
  @ApiOperation({ summary: 'Promotores del sistema anterior con sus eventos y recintos' })
  promoters(@CurrentUser('organizationId') orgId: string) {
    return this.history.promoters(orgId);
  }

  @Patch('promoters/:id')
  @ApiOperation({ summary: 'Ponerle nombre a un promotor del que solo se conocía la clave' })
  rename(
    @CurrentUser('organizationId') orgId: string,
    @Param('id') id: string,
    @Body() body: { name?: unknown }
  ) {
    return this.history.renamePromoter(orgId, id, String(body?.name ?? ''));
  }
}
