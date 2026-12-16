import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AccountsService } from './accounts.service';
import { ClientHubController } from './client-hub.controller';
import { HubAi } from './hub-ai';
import { RoomsService } from './rooms.service';

/** Salas por evento, «Lo tuyo» y accesos del cliente con bóveda (docs/SALAS-Y-ACCESOS.md). */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [ClientHubController],
  providers: [RoomsService, AccountsService, HubAi],
  exports: [RoomsService],
})
export class ClientHubModule {}
