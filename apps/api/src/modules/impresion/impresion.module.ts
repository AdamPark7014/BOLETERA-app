import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TaquillaPosModule } from '../taquilla-pos/taquilla-pos.module';
import { ImpresionController } from './impresion.controller';
import { ImpresionService } from './impresion.service';

@Module({
  imports: [PrismaModule, TaquillaPosModule],
  controllers: [ImpresionController],
  providers: [ImpresionService],
})
export class ImpresionModule {}
