import { Body, Controller, Get, HttpCode, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PaidDeliveryService } from './paid-delivery.service';

export class EntregarDto {
  /** Sí, aunque haya un aviso (compra repetida). */
  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;
}

type Peticion = {
  user: { sub: string; role: string; organizationId?: string | null };
  scopedOrganizationId?: string | null;
};

/** La organización que resolvió `OrgAccessGuard`, como en el resto de `admin/orders`. */
const organizacionDe = (req: Peticion) =>
  (req.scopedOrganizationId ?? req.user.organizationId ?? undefined) as string | undefined;

@ApiTags('Admin')
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
@ApiBearerAuth()
export class PaidDeliveryController {
  constructor(private entregas: PaidDeliveryService) {}

  @Get(':id/entrega')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Compra cobrada sin boletos: si se puede entregar y con qué lugares' })
  revisar(@Request() req: Peticion, @Param('id') id: string) {
    return this.entregas.revisar(organizacionDe(req), id);
  }

  @Post(':id/entrega')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Entrega los boletos de una compra cobrada sin boletos (sin cobrar)' })
  entregar(@Request() req: Peticion, @Param('id') id: string, @Body() body: EntregarDto) {
    return this.entregas.entregar(organizacionDe(req), id, req.user.sub, body);
  }
}
