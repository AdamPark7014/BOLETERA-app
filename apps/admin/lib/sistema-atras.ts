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
  // Analítica se lee junto a Reportes (`pestanasDeReportes`): en Calendario y Pendientes solo cambiaba de módulo a la persona.
  if (ruta !== '/analytics')
    pestanas = pestanas.filter((p) => p.href.split('?')[0] !== '/analytics');
  // Reportes es su propio módulo: el catálogo lo agrupa con Dinero, pero sus pestañas son las de Dinero, no las suyas.
  if (ruta === '/reports' && pestanas.some((p) => p.href.split('?')[0] === '/payouts')) return [];
  return pestanas.filter((p) => {
    const destino = p.href.split('?')[0]!;
    return destino === ruta || !otros.includes(destino);
  });
}

/** Reportes y Analítica son la misma lectura, de lo general al detalle: van juntas en cualquiera de las dos. */
export function pestanasDeReportes(ruta: string, ve: { reportes: boolean; analitica: boolean }) {
  if ((ruta !== '/reports' && ruta !== '/analytics') || !ve.reportes || !ve.analitica) return null;
  return [
    { id: 'reports', label: 'Resumen', href: '/reports' },
    { id: 'analytics', label: 'Por evento', href: '/analytics' },
  ];
}

export function pestanaDe(ruta: string): 'eventos' | 'ventas' | 'mas' {
  const raiz = ruta.split('/').filter(Boolean)[0];
  return raiz === 'events' ? 'eventos' : raiz === 'orders' ? 'ventas' : 'mas';
}
