import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SavedPlansService } from './saved-plans.service';

@ApiTags('Venue Layout / Map Editor')
@Controller('saved-plans')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class SavedPlansController {
  constructor(private plans: SavedPlansService) {}

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  @ApiOperation({ summary: 'Planos predeterminados de la organización (sin el mapa)' })
  list(@CurrentUser('organizationId') orgId: string) {
    return this.plans.list(orgId);
  }

  @Get(':planId')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER')
  @ApiOperation({
    summary: 'Copia del mapa de un plano predeterminado, con identificadores nuevos',
  })
  copy(@CurrentUser('organizationId') orgId: string, @Param('planId') planId: string) {
    return this.plans.copy(orgId, planId);
  }
}
