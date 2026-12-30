import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AccessService } from './access.service';

/** Roles que operan una puerta o una ventanilla. */
const GATE_ROLES = ['SCANNER', 'TAQUILLA', 'ADMIN', 'SUPER_ADMIN'] as const;

type JwtUser = { sub: string; email?: string; role?: string; organizationId?: string | null };

@ApiTags('Access')
@Controller('access')
export class AccessController {
  constructor(private access: AccessService) {}

  @Post('scan')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  scan(
    @Request() req: { user: JwtUser },
    @Body()
    body: {
      ticketCode?: string;
      qrPayload?: string;
      zoneId?: string;
      channel?: string;
      eventId?: string;
      /** ENTRY (omisión) o EXIT para registrar salida. */
      mode?: string;
      /** Tras el aviso «Ya entró una vez sin comprobar»: el personal lo deja pasar. */
      confirmUnverified?: boolean;
    }
  ) {
    // Los campos se copian uno a uno a propósito. Antes se hacía `...body`, así
    // que el cuerpo podía traer su propio `scannedBy` y la trazabilidad de quién
    // escaneó era falsificable (F2-14): ahora sale del token y punto.
    return this.access.scanTicket({
      ticketCode: body.ticketCode,
      qrPayload: body.qrPayload,
      zoneId: body.zoneId,
      scannedBy: req.user.sub,
      channel: body.channel ?? 'TAQUILLA',
      eventId: typeof body.eventId === 'string' && body.eventId ? body.eventId : undefined,
      scannerOrganizationId: req.user.organizationId ?? null,
      scannerRole: req.user.role,
      mode: body.mode?.toUpperCase() === 'EXIT' ? 'EXIT' : 'ENTRY',
      confirmUnverified: body.confirmUnverified === true,
    });
  }

  @Get('tickets/:id/qr')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  qr(
    @Request() req: { user: JwtUser; ip?: string },
    @Param('id') id: string,
    @Query('reason') reason?: string
  ) {
    // El servicio decide si es el titular o una reimpresión de ventanilla; el
    // controller solo entrega la identidad del token, nunca datos del cuerpo (F2-04).
    return this.access.getQrForTicket(id, req.user, { reason, ipAddress: req.ip });
  }

  /** Totales en vivo de la función: entraron, faltan, aforo dentro, por puerta y por minuto. */
  @Get('events/:eventId/live')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  live(@Request() req: { user: JwtUser }, @Param('eventId') eventId: string) {
    return this.access.getLiveStats(eventId, {
      organizationId: req.user.organizationId ?? null,
      role: req.user.role,
    });
  }

  /** Puertas de la función para elegir «mi puerta» y mandar `zoneId` al escanear. */
  @Get('events/:eventId/gates')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  gates(@Request() req: { user: JwtUser }, @Param('eventId') eventId: string) {
    return this.access.listGates(eventId, {
      organizationId: req.user.organizationId ?? null,
      role: req.user.role,
    });
  }

  /** Guarda las puertas de la función, qué zona entra por cada una y si hay reingreso. */
  @Put('events/:eventId/gates')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth()
  saveGates(
    @Request() req: { user: JwtUser },
    @Param('eventId') eventId: string,
    @Body() body: { reentryAllowed?: boolean; maxReentries?: number; gates?: unknown }
  ) {
    return this.access.saveGates(eventId, body ?? {}, {
      userId: req.user.sub,
      organizationId: req.user.organizationId ?? null,
      role: req.user.role,
    });
  }

  /** Deshace la última entrada de un boleto marcada por error (10 min, quien la marcó o ADMIN). */
  @Post('events/:eventId/undo-entry')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  undoEntry(
    @Request() req: { user: JwtUser },
    @Param('eventId') eventId: string,
    @Body() body: { ticketId?: string; reason?: string }
  ) {
    return this.access.undoEntry({
      eventId,
      ticketId: String(body?.ticketId ?? ''),
      reason: body?.reason,
      userId: req.user.sub,
      scannerOrganizationId: req.user.organizationId ?? null,
      scannerRole: req.user.role,
    });
  }

  /** Búsqueda manual por nombre, correo o folio (quien no trae el teléfono). */
  @Get('events/:eventId/lookup')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  lookup(
    @Request() req: { user: JwtUser },
    @Param('eventId') eventId: string,
    @Query('q') q?: string
  ) {
    return this.access.searchTickets(eventId, q ?? '', {
      organizationId: req.user.organizationId ?? null,
      role: req.user.role,
    });
  }

  /** Admite o registra salida tras confirmar la identidad a mano. */
  @Post('events/:eventId/manual-admit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  manualAdmit(
    @Request() req: { user: JwtUser },
    @Param('eventId') eventId: string,
    @Body()
    body: {
      ticketId: string;
      confirmedName: string;
      zoneId?: string;
      channel?: string;
      mode?: string;
    }
  ) {
    return this.access.confirmManualAdmit({
      eventId,
      ticketId: body.ticketId,
      confirmedName: body.confirmedName,
      zoneId: body.zoneId,
      scannedBy: req.user.sub,
      channel: body.channel ?? 'TAQUILLA',
      scannerOrganizationId: req.user.organizationId ?? null,
      scannerRole: req.user.role,
      mode: body.mode?.toUpperCase() === 'EXIT' ? 'EXIT' : 'ENTRY',
    });
  }

  /**
   * Manifiesto del evento para verificación en puerta sin red (F2-15).
   *
   * Solo de la organización del evento (SUPER_ADMIN cruza). Con `?keys=1` y si el
   * evento es de hoy, cada entrada trae `k`, la clave del QR de ese boleto: por eso la
   * respuesta nunca se guarda en cachés (`Cache-Control: no-store`).
   */
  @Get('events/:eventId/manifest')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  manifest(
    @Request() req: { user: JwtUser },
    @Res({ passthrough: true }) res: Response,
    @Param('eventId') eventId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('keys') keys?: string
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return this.access.getEventManifest(
      eventId,
      {
        organizationId: req.user.organizationId ?? null,
        role: req.user.role,
        userId: req.user.sub,
      },
      {
        cursor,
        limit: limit ? Number(limit) : undefined,
        withKeys: keys === '1' || keys === 'true',
      }
    );
  }

  /** Conciliación de un lote de escaneos hechos durante un corte de red (F2-15). */
  /** Entradas sin red por revisar (sin comprobar, a mano o repetidas), para el panel. */
  @Get('events/:eventId/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  review(@Request() req: { user: JwtUser }, @Param('eventId') eventId: string) {
    return this.access.listForReview(eventId, {
      organizationId: req.user.organizationId ?? null,
      role: req.user.role,
    });
  }

  @Post('scans/sync')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...GATE_ROLES)
  @ApiBearerAuth()
  syncScans(
    @Request() req: { user: JwtUser },
    @Body()
    body: {
      channel?: string;
      scans: { ticketId: string; scannedAt?: string; zoneId?: string; mode?: string }[];
    }
  ) {
    return this.access.syncOfflineScans({
      scannedBy: req.user.sub,
      channel: body.channel ?? 'TAQUILLA',
      scans: body.scans,
      scannerOrganizationId: req.user.organizationId ?? null,
      scannerRole: req.user.role,
    });
  }
}
