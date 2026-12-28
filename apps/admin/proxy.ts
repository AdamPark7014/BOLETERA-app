import { NextResponse, type NextRequest } from 'next/server';
import { destinoSistema, sistemaEncendido } from './lib/sistema-ruta';

/**
 * Las pantallas del sistema único se sirven en las direcciones de siempre solo con `SISTEMA_UNICO=1`.
 * Estas pantallas se pueden encender sin recompilar (cambiar el `.env`); la pestaña Precios solo al compilar.
 * Apagado no toca nada (ni cookies ni sesión) y la ruta nueva no se descarga.
 */
export function proxy(request: NextRequest) {
  const destino = destinoSistema(
    request.nextUrl.pathname,
    sistemaEncendido() ? '1' : undefined,
    request.nextUrl.searchParams.get('seccion')
  );
  if (!destino) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = destino;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ['/dashboard', '/events', '/events/:id', '/orders', '/promotor'],
};
