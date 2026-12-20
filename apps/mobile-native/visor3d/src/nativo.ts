/*
 * Salida de eventos hacia la app. Un solo formato (JSON de una línea) por tres caminos:
 *  - Android: `window.BtNativo.evento(texto)` (@JavascriptInterface).
 *  - iOS: `window.webkit.messageHandlers.btNativo.postMessage(texto)` (WKScriptMessageHandler).
 *  - Navegador (pruebas): se guardan en `window.__btEventos` y salen por `console.debug('[btVisor]', …)`.
 */
import type { EventoVisor } from './tipos';

interface PuenteAndroid {
  evento(texto: string): void;
}
interface PuenteIos {
  postMessage(texto: string): void;
}

declare global {
  interface Window {
    BtNativo?: PuenteAndroid;
    webkit?: { messageHandlers?: { btNativo?: PuenteIos } };
    __btEventos?: EventoVisor[];
  }
}

export function emitir(evento: EventoVisor): void {
  const texto = JSON.stringify(evento);
  try {
    if (window.BtNativo && typeof window.BtNativo.evento === 'function') {
      window.BtNativo.evento(texto);
      return;
    }
    const ios = window.webkit?.messageHandlers?.btNativo;
    if (ios) {
      ios.postMessage(texto);
      return;
    }
  } catch {
    // La app se fue (la vista se destruyó mientras la página hablaba): no hay a quién avisar.
    return;
  }
  (window.__btEventos ??= []).push(evento);
  console.debug('[btVisor]', texto);
}
