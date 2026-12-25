import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../modules/prisma/prisma.module';
import { RedisService } from './redis.service';
import { ReadCacheService } from './read-cache.service';
import { AuditService } from './audit.service';
import { CatalogChangeInterceptor } from './catalog-change.interceptor';
import { CatalogVersionService } from './catalog-version.service';
import { ChargeRulesService } from './charges/charge-rules.service';
import { EventStatementService } from './charges/event-statement.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    RedisService,
    ReadCacheService,
    CatalogVersionService,
    { provide: APP_INTERCEPTOR, useClass: CatalogChangeInterceptor },
    AuditService,
    ChargeRulesService,
    EventStatementService,
  ],
  exports: [
    RedisService,
    ReadCacheService,
    CatalogVersionService,
    AuditService,
    ChargeRulesService,
    EventStatementService,
  ],
})
export class CommonModule {}
