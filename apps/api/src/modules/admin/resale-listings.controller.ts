import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ResaleListingsService } from './resale-listings.service';

type Req = { user?: { organizationId?: string | null }; scopedOrganizationId?: string | null };

/** Organización de la petición (la que resolvió OrgAccessGuard), igual que `AdminController`. */
const scopeOf = (req: Req) =>
  (req.scopedOrganizationId ?? req.user?.organizationId ?? undefined) as string;

/** Reventa del panel: mismos roles que «Pagos a vendedores» (ADMIN, SUPER_ADMIN y FINANCE). Solo lectura. */
@ApiTags('Admin')
@Controller('admin/resale')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OrgAccessGuard)
@ApiBearerAuth()
@Roles('ADMIN', 'SUPER_ADMIN', 'FINANCE')
export class ResaleListingsController {
  constructor(private listings: ResaleListingsService) {}

  @Get('listings')
  @ApiOperation({
    summary: 'Anuncios de reventa de la organización, con totales y sobreprecio (?status=&limit=)',
  })
  list(@Request() req: Req, @Query('status') status?: string, @Query('limit') limit?: string) {
    return this.listings.list(scopeOf(req), { status, limit });
  }
}
