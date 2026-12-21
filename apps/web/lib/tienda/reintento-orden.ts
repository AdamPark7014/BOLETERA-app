/**
 * `POST /orders` puede contestar 409 `ORDER_ACCESS_BUSY`: la credencial de esa orden la está usando otro intento al
 * mismo tiempo (un doble toque, o el reintento de una red que se cayó). No es un error de la compra: la orden sigue
 * en pie y basta repetir, tras ~1 s, la MISMA petición con la MISMA `Idempotency-Key`. Aquí se hace eso, con tope,
 * y si sigue ocupada se devuelve la última respuesta para que la pantalla diga qué pasa. Módulo puro, sin imports.
 */

export const ORDER_ACCESS_BUSY = 'ORDER_ACCESS_BUSY';

/** Cuánto se espera antes de repetir (lo que pide el API) y cuántas veces se envía en total. */
export const ESPERA_ACCESO_OCUPADO_MS = 1000;
export const ENVIOS_ACCESO_OCUPADO = 3;

/** ¿La respuesta es el 409 `ORDER_ACCESS_BUSY`? No consume el cuerpo: lee una copia. */
export async function esAccesoOcupado(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  try {
    const cuerpo: unknown = await res.clone().json();
    return (
      typeof cuerpo === 'object' &&
      cuerpo !== null &&
      (cuerpo as { code?: unknown }).code === ORDER_ACCESS_BUSY
    );
  } catch {
    return false;
  }
}

const dormir = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms));

/**
 * Envía la orden y, mientras el API conteste `ORDER_ACCESS_BUSY`, la repite igual tras una pausa. `enviar` debe
 * armar siempre la misma petición (misma llave de idempotencia): eso es lo que vuelve seguro repetirla.
 */
export async function enviarOrden(
  enviar: () => Promise<Response>,
  opciones: {
    esperar?: (ms: number) => Promise<void>;
    esperaMs?: number;
    envios?: number;
  } = {}
): Promise<Response> {
  const esperar = opciones.esperar ?? dormir;
  const esperaMs = opciones.esperaMs ?? ESPERA_ACCESO_OCUPADO_MS;
  const envios = Math.max(1, opciones.envios ?? ENVIOS_ACCESO_OCUPADO);
  let res = await enviar();
  for (let n = 1; n < envios && (await esAccesoOcupado(res)); n += 1) {
    await esperar(esperaMs);
    res = await enviar();
  }
  return res;
}
