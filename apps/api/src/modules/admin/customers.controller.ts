import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CustomersService } from './customers.service';

type Req = { user?: { organizationId?: string | null }; scopedOrganizationId?: string | null };

/** Organización de la petición (la que resolvió OrgAccessGuard), igual que `AdminController`. */
const scopeOf = (req: Req) =>
  (req.scopedOrganizationId ?? req.user?.organizationId ?? undefined) as string;

/**
 * Clientes del panel (21-12-2026). Solo lectura. Mismos roles que el resto de «Ventas y clientes» (`marketing.manage` en
 * el panel): administración de la organización. Reglas de segmentos y de quién es cliente en `customers.rules.ts`.
 */
@ApiTags('Admin')
@Controller('admin/customers')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OrgAccessGuard)
@ApiBearerAuth()
@Roles('ADMIN', 'SUPER_ADMIN')
export class CustomersController {
  constructor(private customers: CustomersService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Cifras, segmentos, riesgo y mejores compradores (?days=30|90|365)' })
  overview(@Request() req: Req, @Query('days') days?: string) {
    return this.customers.overview(scopeOf(req), days);
  }

  @Get()
  @ApiOperation({ summary: 'Cartera: búsqueda, segmento y canal, con paginación' })
  list(
    @Request() req: Req,
    @Query('search') search?: string,
    @Query('segment') segment?: string,
    @Query('channel') channel?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.customers.list(scopeOf(req), { search, segment, channel, page, limit });
  }

  @Get('detail')
  @ApiOperation({ summary: 'Ficha de un cliente por correo (?email=)' })
  detail(@Request() req: Req, @Query('email') email?: string) {
    return this.customers.detail(scopeOf(req), email ?? '');
  }
}
