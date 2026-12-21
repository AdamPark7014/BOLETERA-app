// Pantallas de administración v5 de las listas (Clientes, Compradores, Liquidaciones, Reembolsos…): las que ya están
// listas para main y se pintan con el marco v5 (`_v5/rutas.ts` las lee de aquí). Se agrega la ruta al cerrar su pantalla.

export const RUTAS_V5_LISTAS: readonly string[] = [
  '/crm',
  '/compradores',
  '/payouts',
  '/dinero/reembolsos',
  '/staff',
  '/campaigns',
  '/resale',
  '/resale/payouts',
  '/memberships',
  '/season',
  '/automations',
  '/clientes',
  '/settings/content',
];

/**
 * Pantallas v5 con un id en la ruta: `/clientes/<orgId>` (un cliente con sus salas y accesos) y `/salas/<eventId>`
 * (la sala de un evento). `usaMarcoV5` las lee de aquí para no listar cada id.
 */
export function esRutaListaDinamica(pathname: string): boolean {
  const ruta = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  const partes = ruta.split('/').filter(Boolean);
  return partes.length === 2 && (partes[0] === 'clientes' || partes[0] === 'salas');
}
