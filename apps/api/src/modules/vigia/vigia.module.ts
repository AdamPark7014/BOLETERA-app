import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { VigiaController } from './vigia.controller';
import { VigiaService } from './vigia.service';

/** Registro de errores inesperados y avisos a operación. `RedisService` llega del módulo común. */
@Module({
  imports: [NotificationModule],
  controllers: [VigiaController],
  providers: [VigiaService],
  exports: [VigiaService],
})
export class VigiaModule {}
