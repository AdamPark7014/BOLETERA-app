import { Body, Controller, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PromoterPortal } from '../auth/promoter-portal.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AccountsService } from './accounts.service';
import { HUB_ROLES, HubActor } from './hub-actor';
import { RoomsService } from './rooms.service';

type Req = { user: HubActor };
type Body_ = Record<string, unknown>;

/**
 * Salas por evento y accesos del cliente (docs/SALAS-Y-ACCESOS.md). Abierto al promotor (@PromoterPortal): cada
 * servicio filtra por círculo y por cliente, y lo que no le toca responde 404.
 */
@ApiTags('Client hub')
@Controller('client-hub')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@PromoterPortal()
@Roles(...HUB_ROLES)
export class ClientHubController {
  constructor(
    private rooms: RoomsService,
    private accounts: AccountsService
  ) {}

  // Salas e hilos
  @Get('inbox')
  @ApiOperation({ summary: '«Lo tuyo»: hilos que te tocan en todas tus salas' })
  inbox(@Request() req: Req) {
    return this.rooms.inbox(req.user);
  }

  @Get('rooms')
  @ApiOperation({ summary: 'Salas donde participas' })
  listRooms(@Request() req: Req) {
    return this.rooms.rooms(req.user);
  }

  @Get('events/:eventId/room')
  @ApiOperation({ summary: 'Sala del evento con los hilos que puedes ver' })
  room(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.rooms.room(req.user, eventId);
  }

  @Post('events/:eventId/room/threads')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Abrir un hilo (la IA sugiere tema, prioridad y protocolo)' })
  createThread(@Request() req: Req, @Param('eventId') eventId: string, @Body() body: Body_) {
    return this.rooms.createThread(req.user, eventId, body ?? {});
  }

  @Get('events/:eventId/room/members')
  members(@Request() req: Req, @Param('eventId') eventId: string) {
    return this.rooms.members(req.user, eventId);
  }

  @Post('events/:eventId/room/members')
  addMember(@Request() req: Req, @Param('eventId') eventId: string, @Body() body: Body_) {
    return this.rooms.addMember(req.user, eventId, body ?? {});
  }

  @Patch('events/:eventId/room/members/:memberId')
  updateMember(
    @Request() req: Req,
    @Param('eventId') eventId: string,
    @Param('memberId') memberId: string,
    @Body() body: Body_
  ) {
    return this.rooms.updateMember(req.user, eventId, memberId, body ?? {});
  }

  @Get('threads/:id')
  thread(@Request() req: Req, @Param('id') id: string) {
    return this.rooms.thread(req.user, id);
  }

  @Post('threads/:id/messages')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  post(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    return this.rooms.post(req.user, id, body ?? {});
  }

  @Patch('threads/:id')
  update(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    return this.rooms.update(req.user, id, body ?? {});
  }

  @Post('threads/:id/protocol')
  setProtocol(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    return this.rooms.setProtocol(req.user, id, body ?? {});
  }

  @Patch('threads/:id/protocol/:step')
  markStep(
    @Request() req: Req,
    @Param('id') id: string,
    @Param('step') step: string,
    @Body() body: Body_
  ) {
    return this.rooms.markStep(req.user, id, step, body ?? {});
  }

  @Post('threads/:id/summary')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  summarize(@Request() req: Req, @Param('id') id: string) {
    return this.rooms.summarize(req.user, id);
  }

  // Clientes y accesos
  @Get('clients')
  clients(@Request() req: Req) {
    return this.accounts.clients(req.user);
  }

  @Get('clients/:orgId')
  client(@Request() req: Req, @Param('orgId') orgId: string) {
    return this.accounts.client(req.user, orgId);
  }

  @Get('clients/:orgId/accounts')
  clientAccounts(@Request() req: Req, @Param('orgId') orgId: string) {
    return this.accounts.listForClient(req.user, orgId);
  }

  @Post('clients/:orgId/accounts/preview')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Alta masiva: vista previa (no crea nada)' })
  preview(@Request() req: Req, @Param('orgId') orgId: string, @Body() body: Body_) {
    return this.accounts.preview(req.user, orgId, body ?? {});
  }

  @Post('clients/:orgId/accounts')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Alta masiva: crear las cuentas confirmadas' })
  confirm(@Request() req: Req, @Param('orgId') orgId: string, @Body() body: Body_) {
    return this.accounts.confirm(req.user, orgId, body ?? {});
  }

  @Get('accounts/mine')
  @ApiOperation({ summary: 'Promotor: accesos de su organización' })
  mine(@Request() req: Req) {
    return this.accounts.listMine(req.user);
  }

  @Get('me/account')
  me(@Request() req: Req) {
    return this.accounts.me(req.user);
  }

  @Post('me/password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  changeMine(@Request() req: Req, @Body() body: Body_) {
    return this.accounts.changeMine(req.user, body ?? {});
  }

  @Patch('accounts/:id')
  updateAccount(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    const b = body ?? {};
    return b.recoveryEmail !== undefined
      ? this.accounts.setRecoveryEmail(req.user, id, b)
      : this.accounts.setActive(req.user, id, b);
  }

  @Post('accounts/:id/reveal')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Bóveda: ver la contraseña (exige tu contraseña; queda auditado)' })
  reveal(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    return this.accounts.reveal(req.user, id, body ?? {});
  }

  @Post('accounts/:id/password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetPassword(@Request() req: Req, @Param('id') id: string, @Body() body: Body_) {
    return this.accounts.resetPassword(req.user, id, body ?? {});
  }
}
