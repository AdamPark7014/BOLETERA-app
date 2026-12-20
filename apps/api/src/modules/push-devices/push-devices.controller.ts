import { Body, Controller, Delete, Get, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PushDevicesService } from './push-devices.service';

type AuthedRequest = { user: { sub: string } };

@ApiTags('Push devices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/devices')
export class PushDevicesController {
  constructor(private readonly devices: PushDevicesService) {}

  @Get()
  list(@Request() req: AuthedRequest) {
    return this.devices.list(req.user.sub);
  }

  /** `{ platform: 'ANDROID' | 'IOS', token, appVersion?, locale? }` */
  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  register(
    @Request() req: AuthedRequest,
    @Body() body: { platform?: string; token?: string; appVersion?: string; locale?: string }
  ) {
    return this.devices.register(req.user.sub, body ?? {});
  }

  /** `{ token }`: al cerrar sesión en ese teléfono. */
  @Delete()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  unregister(@Request() req: AuthedRequest, @Body() body: { token?: string }) {
    return this.devices.unregister(req.user.sub, body?.token);
  }
}
