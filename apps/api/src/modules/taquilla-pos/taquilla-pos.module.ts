import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { TaquillaPosService } from './taquilla-pos.service';
import { TaquillaPosController } from './taquilla-pos.controller';
import { TaquillaEnsayoController } from './taquilla-ensayo.controller';
import { VentaDeCajaController } from './venta-de-caja.controller';
import { VentaDeCajaService } from './venta-de-caja.service';

@Module({
  imports: [PrismaModule, InventoryModule, OrdersModule],
  controllers: [TaquillaPosController, TaquillaEnsayoController, VentaDeCajaController],
  providers: [TaquillaPosService, VentaDeCajaService],
  exports: [TaquillaPosService],
})
export class TaquillaPosModule {}
