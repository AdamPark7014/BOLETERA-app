import type { NextRequest } from 'next/server';
import { GALLETA_VISTA, VISTA_SEGUNDOS, pasePara } from '@/lib/tienda/vista-previa';

export const dynamic = 'force-dynamic';

/**
 * `/vista-nueva?clave=…` deja ver la tienda nueva solo en este teléfono; `/vista-nueva?salir=1` regresa a la de
 * siempre. Sin `TIENDA_GRANDE_CLAVE` en el servidor, esta dirección no existe.
 */
export function GET(request: NextRequest) {
  const parametros = request.nextUrl.searchParams;
  const salir = parametros.get('salir') === '1';
  const pase = salir ? '' : pasePara(parametros.get('clave'), process.env.TIENDA_GRANDE_CLAVE);
  if (pase === null) {
    return new Response('No encontrado', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const segura = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return new Response(null, {
    status: 303,
    headers: {
      // Relativa: detrás del proxy, la dirección de la petición es la interna.
      Location: '/',
      'Set-Cookie': `${GALLETA_VISTA}=${pase}; Path=/; Max-Age=${salir ? 0 : VISTA_SEGUNDOS}; HttpOnly; SameSite=Lax${segura}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    },
  });
}
