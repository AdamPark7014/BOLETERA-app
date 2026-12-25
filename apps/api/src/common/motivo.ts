import { BadRequestException } from '@nestjs/common';

/** El mismo mínimo que piden el panel y la caja al escribir. */
export const LETRAS_MOTIVO = 8;
const MAXIMO = 300;
/** Lo que anota la bitácora cuando la caja quita lugares de su venta en curso, sin preguntar nada. */
export const MOTIVO_VENTA = 'Quitado de la venta';

/**
 * Quien suelta un apartado como personal (panel o caja) deja dicho por qué: queda en la bitácora. Lo exige el API, no
 * solo la pantalla.
 */
export function motivoObligatorio(reason: unknown): string {
  const texto = typeof reason === 'string' ? reason.trim() : '';
  if (texto.length < LETRAS_MOTIVO) {
    throw new BadRequestException(`Escribe el motivo: al menos ${LETRAS_MOTIVO} letras.`);
  }
  if (texto.length > MAXIMO) {
    throw new BadRequestException(`El motivo admite hasta ${MAXIMO} letras.`);
  }
  return texto;
}
