/**
 * A dónde regresa «Atrás» y qué pestaña de la barra queda encendida en las pantallas del panel que van dentro del
 * marco del sistema único. Se decide por la dirección, no por el historial: quien llega con un enlace también regresa
 * a un lugar con sentido.
 */
export const MAS = '/dashboard?vista=mas';

/** Pantallas que cuelgan de otra que no es su carpeta. */
const PADRE: Readonly<Record<string, string>> = {
  salas: '/clientes',
  'settings/content': MAS,
  'settings/branding': MAS,
  'settings/organization': MAS,
  'settings/payments': MAS,
  'dinero/cargos': MAS,
  'dinero/comisiones': MAS,
  'dinero/conciliacion': MAS,
  'dinero/iva': MAS,
  'dinero/reembolsos': MAS,
  'billing/cfdi': MAS,
};

export function atrasDe(ruta: string, seccion: string | null = null): string {
  const partes = ruta.split('/').filter(Boolean);
  const [raiz, segunda] = partes;
  if (!raiz) return MAS;
  // Una sección del evento (zonas, fases…) regresa al resumen del mismo evento.
  if (raiz === 'events' && partes.length === 2 && seccion) return `/events/${segunda}`;
  const propio =
    PADRE[partes.slice(0, 2).join('/')] ?? (partes.length > 1 ? PADRE[raiz] : undefined);
  if (propio) return propio;
  if (partes.length > 1) return `/${partes.slice(0, -1).join('/')}`;
  return MAS;
}

/**
 * Las pestañas de un módulo sin las que son otro módulo de la barra (Órdenes es «Ventas», Tablero es «Hoy»): tocarlas
 * cambiaba de lugar. `otros` son esos destinos; la pantalla en la que se está siempre se queda.
 */
export function pestanasPropias<T extends { href: string }>(
  pestanas: readonly T[],
  otros: readonly string[],
  ruta: string
): T[] {
  // Dinero es una sola familia: Reportes se queda en la tira aunque también esté en la barra, para que las pestañas
  // sean las mismas en todas sus pantallas.
  const dinero = pestanas.some((p) => p.href.split('?')[0] === '/payouts');
  return pestanas.filter((p) => {
    const destino = p.href.split('?')[0]!;
    if (dinero && destino === '/reports') return true;
    return destino === ruta || !otros.includes(destino);
  });
}

export function pestanaDe(ruta: string): 'eventos' | 'ventas' | 'mas' {
  const raiz = ruta.split('/').filter(Boolean)[0];
  return raiz === 'events' ? 'eventos' : raiz === 'orders' ? 'ventas' : 'mas';
}
