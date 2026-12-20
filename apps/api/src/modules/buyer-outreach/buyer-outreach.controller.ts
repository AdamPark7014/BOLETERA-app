import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { BuyerOutreachService, buyerEmailsEnabled } from './buyer-outreach.service';

type AuthedRequest = { user: { sub: string; role?: string } };

/**
 * Avisos a compradores y cortesías por correo. Sin `send: true` (o con el candado
 * `BUYER_EMAILS_ENABLED` apagado) solo regresan la vista previa.
 */
@ApiTags('Buyer outreach')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
@Controller('admin/events/:eventId')
export class BuyerOutreachController {
  constructor(private readonly outreach: BuyerOutreachService) {}

  /** Cuántos recibirían un aviso y si el envío está activo. */
  @Get('announcements/audience')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  async audience(@Param('eventId') eventId: string) {
    const to = await this.outreach.recipients(eventId);
    return { recipients: to.length, sendingEnabled: buyerEmailsEnabled() };
  }

  /** `{ subject, message, send? }` */
  @Post('announcements')
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  announce(
    @Request() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Body() body: { subject?: string; message?: string; send?: boolean }
  ) {
    return this.outreach.announce(eventId, body ?? {}, {
      userId: req.user.sub,
      role: req.user.role,
    });
  }

  /** `{ offerId, reason?, recipients: [{ name, email, quantity }], send? }` */
  @Post('courtesies')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  courtesies(
    @Request() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Body() body: { offerId?: string; reason?: string; recipients?: unknown; send?: boolean }
  ) {
    return this.outreach.courtesies(eventId, body ?? {}, {
      userId: req.user.sub,
      role: req.user.role,
    });
  }
}
