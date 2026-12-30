import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { anotarFalla, registroDeFallasDeCliente } from './fallas-de-cliente';

/**
 * Puerta por donde la tienda, el panel, la taquilla y las apps avisan que una pantalla falló.
 * Es pública (una pantalla rota puede no tener sesión) y por eso no devuelve nada, no guarda nada en
 * la base y todo lo recibido pasa por `limpiarFalla`. Siempre contesta 204: quien avisa no aprende nada.
 */
@ApiTags('Vigía')
@Controller('vigia')
export class VigiaController {
  @Post('fallas')
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Una pantalla avisa de una falla (sin mensaje ni datos de la persona)' })
  falla(@Body() cuerpo: Record<string, unknown>): void {
    anotarFalla(registroDeFallasDeCliente, cuerpo);
  }
}
