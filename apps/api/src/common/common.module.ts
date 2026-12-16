import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../modules/prisma/prisma.module';
import { RedisService } from './redis.service';
import { ReadCacheService } from './read-cache.service';
import { AuditService } from './audit.service';
import { ChargeRulesService } from './charges/charge-rules.service';
import { EventStatementService } from './charges/event-statement.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    RedisService,
    ReadCacheService,
    AuditService,
    ChargeRulesService,
    EventStatementService,
  ],
  exports: [
    RedisService,
    ReadCacheService,
    AuditService,
    ChargeRulesService,
    EventStatementService,
  ],
})
export class CommonModule {}
