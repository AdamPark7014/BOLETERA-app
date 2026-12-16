import { Controller, Get, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AutomationService } from './automation.service';
import { InternalSecretGuard } from './internal-secret.guard';

type AuthedRequest = { user: { role?: string; organizationId?: string | null } };

/**
 * Pantalla «Automatizaciones» del panel.
 *
 * SUPER_ADMIN ve toda la plataforma; ADMIN (rol por organización) ve el estado de
 * los procesos sin cifras de otras organizaciones y solo los avisos de la suya.
 * `OrgAccessGuard` rechaza al ADMIN sin organización. No existe ninguna ruta que
 * vacíe la cola de avisos.
 */
@ApiTags('Admin · Automatizaciones')
@Controller('admin/automations')
@UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
@ApiBearerAuth()
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Estado de los procesos automáticos, avisos y conciliación' })
  overview(@Request() req: AuthedRequest) {
    return this.automation.overview(req.user);
  }

  @Post('notifications/retry')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Reintentar los avisos a compradores que fallaron' })
  retryNotifications(@Request() req: AuthedRequest) {
    return this.automation.retryNotifications(req.user);
  }
}

/**
 * Rutas que dispara el worker. Sin sesión de usuario: `X-Internal-Secret`.
 * Cada una es idempotente y segura con varias réplicas del worker.
 */
@ApiTags('Internal · Automatización')
@Controller('internal/automation')
@UseGuards(InternalSecretGuard)
export class AutomationInternalController {
  constructor(private readonly automation: AutomationService) {}

  @Post('drain-outbox')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reenvía a la cola los avisos del buzón (X-Internal-Secret)' })
  drainOutbox() {
    return this.automation.drainOutbox();
  }

  @Post('expire-waitlist-claims')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vence turnos de lista de espera (X-Internal-Secret)' })
  expireWaitlistClaims() {
    return this.automation.expireWaitlistClaims();
  }

  @Post('event-reminders')
  @HttpCode(200)
  @ApiOperation({ summary: 'Recordatorios de eventos en 24 h (X-Internal-Secret)' })
  eventReminders() {
    return this.automation.eventReminders();
  }

  @Post('reconciliation-checks')
  @HttpCode(200)
  @ApiOperation({ summary: 'Chequeos de conciliación de plataforma (X-Internal-Secret)' })
  reconciliationChecks() {
    return this.automation.reconciliationChecks();
  }
}
