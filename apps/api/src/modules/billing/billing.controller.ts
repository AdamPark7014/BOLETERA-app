import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { BillingService } from './billing.service';

@ApiTags('Billing / CFDI')
@ApiBearerAuth()
@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
@Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN')
export class BillingController {
  constructor(private billing: BillingService) {}

  /** Finanzas consulta, no configura ni timbra: sabe si hay llave del PAC, pero no la recibe. */
  @Get(':orgId/fiscal-profile')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'Get organization fiscal profile (CFDI)' })
  async getProfile(@Param('orgId') orgId: string, @Request() req: { user: { role?: string } }) {
    const profile = await this.billing.getFiscalProfile(orgId);
    if (!profile || req.user.role !== 'FINANCE') return profile;
    return { ...profile, pacApiKey: profile.pacApiKey ? '••••' : null };
  }

  @Post(':orgId/fiscal-profile')
  @ApiOperation({ summary: 'Upsert fiscal profile for CFDI stamping' })
  upsertProfile(
    @Param('orgId') orgId: string,
    @Body()
    body: {
      rfc: string;
      legalName: string;
      regimenFiscal?: string;
      codigoPostal: string;
      serie?: string;
      pacMode?: string;
      pacProvider?: string;
      pacApiKey?: string;
    }
  ) {
    return this.billing.upsertFiscalProfile(orgId, body);
  }

  @Post(':orgId/cfdi/stamp')
  @ApiOperation({ summary: 'Stamp CFDI 4.0 for a completed order (sandbox by default)' })
  stamp(
    @Param('orgId') orgId: string,
    @Body()
    body: {
      orderId: string;
      receptorRfc: string;
      receptorNombre: string;
      receptorUsoCfdi?: string;
    }
  ) {
    return this.billing.stampOrderInvoice(orgId, body);
  }

  @Get(':orgId/cfdi')
  @Roles('PROMOTER', 'ADMIN', 'SUPER_ADMIN', 'FINANCE')
  @ApiOperation({ summary: 'List CFDI invoices for organization' })
  list(@Param('orgId') orgId: string) {
    return this.billing.listInvoices(orgId);
  }
}
