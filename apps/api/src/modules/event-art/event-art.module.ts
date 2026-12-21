import { Module } from '@nestjs/common';
import { ArtVision } from './art-vision';
import { EventArtController } from './event-art.controller';
import { EventArtService } from './event-art.service';

/**
 * Arte de eventos y artistas. `PrismaModule` es global. Lo importan los módulos que crean o editan eventos
 * y artistas para pedir el arte en segundo plano.
 */
@Module({
  controllers: [EventArtController],
  providers: [EventArtService, ArtVision],
  exports: [EventArtService],
})
export class EventArtModule {}
