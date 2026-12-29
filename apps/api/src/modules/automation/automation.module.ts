import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationModule } from '../notification/notification.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { VigiaModule } from '../vigia/vigia.module';
import { WaitlistModule } from '../waitlist/waitlist.module';
import { AutomationController, AutomationInternalController } from './automation.controller';
import { AutomationService } from './automation.service';
import { EventRemindersService } from './event-reminders.service';
import { InternalSecretGuard } from './internal-secret.guard';

/**
 * Automatización de procesos: pantalla del panel (`GET /admin/automations`) y
 * rutas internas que dispara el worker. La lógica de cada proceso vive en su
 * módulo (avisos, lista de espera, conciliación); aquí solo se coordina y se
 * expone, para no abrir un segundo camino hacia los mismos datos.
 */
@Module({
  imports: [
    AuthModule,
    PrismaModule,
    NotificationModule,
    WaitlistModule,
    ReconciliationModule,
    VigiaModule,
  ],
  controllers: [AutomationController, AutomationInternalController],
  providers: [AutomationService, EventRemindersService, InternalSecretGuard],
})
export class AutomationModule {}
