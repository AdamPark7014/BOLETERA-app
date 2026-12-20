import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FavoritesService } from './favorites.service';

type AuthedRequest = { user: { sub: string } };

@ApiTags('Favorites')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  list(@Request() req: AuthedRequest) {
    return this.favorites.list(req.user.sub);
  }

  /** Junta los guardados del teléfono (sin cuenta) con los de la cuenta. */
  @Put()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  merge(@Request() req: AuthedRequest, @Body() body: { eventIds?: unknown }) {
    return this.favorites.merge(req.user.sub, body?.eventIds);
  }

  @Post(':eventId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  add(@Request() req: AuthedRequest, @Param('eventId') eventId: string) {
    return this.favorites.add(req.user.sub, eventId);
  }

  @Delete(':eventId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  remove(@Request() req: AuthedRequest, @Param('eventId') eventId: string) {
    return this.favorites.remove(req.user.sub, eventId);
  }
}
