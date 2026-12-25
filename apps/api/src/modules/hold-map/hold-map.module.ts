import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HoldMapController } from './hold-map.controller';
import { HoldMapService } from './hold-map.service';

@Module({
  imports: [PrismaModule],
  controllers: [HoldMapController],
  providers: [HoldMapService],
})
export class HoldMapModule {}
