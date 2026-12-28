/**
 * A qué pantalla nueva va cada ruta con `SISTEMA_UNICO=1`. Apagado (cualquier otro valor) no hay destino y el
 * proxy deja pasar la petición tal cual. Las secciones de un evento que aún no tienen dibujo siguen siendo las
 * de siempre.
 */
const FIJAS: Record<string, string> = {
  '/dashboard': '/sistema/hoy',
  '/events': '/sistema/eventos',
  '/orders': '/sistema/ventas',
  '/promotor': '/sistema/promotor',
};

/**
 * El interruptor del panel: `SISTEMA_UNICO=1` (se lee en cada petición) o haber compilado con él
 * (`NEXT_PUBLIC_SISTEMA_UNICO`, que además enciende la pestaña Precios; ver `next.config.ts`).
 */
export const sistemaEncendido = (): boolean =>
  process.env.SISTEMA_UNICO === '1' || process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1';

export function destinoSistema(
  ruta: string,
  interruptor: string | undefined,
  seccion: string | null = null
): string | null {
  if (interruptor !== '1') return null;
  if (Object.hasOwn(FIJAS, ruta)) return FIJAS[ruta]!;
  // La ficha: solo el resumen del evento (`new` y `series` son otras pantallas).
  const id = /^\/events\/([^/]+)$/.exec(ruta)?.[1];
  if (!id || id === 'new' || id === 'series') return null;
  return seccion === null || seccion === 'evento' || seccion === 'resumen'
    ? `/sistema/evento/${id}`
    : null;
}
