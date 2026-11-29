import { ApiError } from './api';
import { looksSpanish } from './errors';

/**
 * Frase en español para mostrar cuando una acción falla.
 *
 * En 400 y 409 el API explica la regla en español («Ya tienes un artista con ese nombre.»,
 * «Ana está en 3 evento(s). Quítala de ellos antes de borrarla.»). `ApiError.userMessage` recorta
 * ese texto si pasa de 160 caracteres y lo cambia por una frase genérica; aquí se conserva
 * completo siempre que esté en español. Todo lo demás cae en el mensaje genérico de `ApiError`.
 */
export function actionMessage(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) {
    const raw = cause.rawMessage.trim();
    if ((cause.status === 400 || cause.status === 409) && raw && looksSpanish(raw)) {
      return raw.length > 400 ? `${raw.slice(0, 397)}…` : raw;
    }
    return cause.userMessage;
  }
  return fallback;
}
