/*
 * `troika-three-text` con una sola diferencia: `preloadFont` SIEMPRE termina.
 *
 * Los rótulos 3D de la web (`<Text>` de drei) esperan con `suspend()` a que `preloadFont` avise que la letra está lista, y el `Suspense`
 * de react-three-fiber pinta NADA de la escena mientras algo espera. Si armar las letras falla (el worker de blob no arranca en un
 * WKWebView con `loadFileURL`, la letra no se pudo leer, poca memoria), troika rechaza su promesa por dentro y nunca llama al aviso:
 * la escena entera se queda sin dibujar (lienzo negro, `dibujos 0`) por culpa de unos rótulos. Aquí, si el aviso no llega a tiempo,
 * se da por terminado: la escena se dibuja y esos rótulos quedan vacíos (o aparecen más tarde si la letra al fin llega).
 *
 * El empaquetado (`build.mjs`) pone este archivo en lugar de `troika-three-text` y deja el verdadero como `troika-three-text-real`.
 */
import { preloadFont as preloadFontReal } from 'troika-three-text-real';

export * from 'troika-three-text-real';

/** Lo máximo que la escena espera por las letras antes de dibujarse sin ellas. */
export const ESPERA_MAXIMA_LETRAS_MS = 3500;

export function preloadFont(
  opciones: { font?: string | null; characters?: string | string[]; sdfGlyphSize?: number },
  aviso?: () => void
): void {
  let avisado = false;
  const avisar = (): void => {
    if (avisado) return;
    avisado = true;
    window.clearTimeout(plazo);
    aviso?.();
  };
  const plazo = window.setTimeout(avisar, ESPERA_MAXIMA_LETRAS_MS);
  try {
    preloadFontReal(opciones, avisar);
  } catch {
    avisar();
  }
}
