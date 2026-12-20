import { Controller, Delete, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FollowsService } from './follows.service';

type AuthedRequest = { user: { sub: string } };

/** `kind`: artist | venue | organizer (también artista, recinto, organizador). */
@ApiTags('Follows')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/follows')
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @Get()
  list(@Request() req: AuthedRequest) {
    return this.follows.list(req.user.sub);
  }

  /** Próximas fechas de lo que sigo. */
  @Get('events')
  upcoming(@Request() req: AuthedRequest) {
    return this.follows.upcoming(req.user.sub);
  }

  @Get(':kind/:targetId')
  status(
    @Request() req: AuthedRequest,
    @Param('kind') kind: string,
    @Param('targetId') targetId: string
  ) {
    return this.follows.status(req.user.sub, kind, targetId);
  }

  @Post(':kind/:targetId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  follow(
    @Request() req: AuthedRequest,
    @Param('kind') kind: string,
    @Param('targetId') targetId: string
  ) {
    return this.follows.follow(req.user.sub, kind, targetId);
  }

  @Delete(':kind/:targetId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  unfollow(
    @Request() req: AuthedRequest,
    @Param('kind') kind: string,
    @Param('targetId') targetId: string
  ) {
    return this.follows.unfollow(req.user.sub, kind, targetId);
  }
}
