/**
 * La barra del panel (y quién soy) en un solo lugar: la usan las pantallas del sistema único y las de siempre cuando
 * van dentro del mismo marco. Cada perfil ve solo lo suyo: la barra sale de sus módulos.
 */
import type { ItemNav, Persona } from '@boletera/ui/src/sistema';
import type { Modulo } from '@boletera/shared';
import { isKnownRole, ROLE_LABELS } from '@/lib/permissions';
import { TAQUILLA_URL } from '@/lib/web-url';

export type Activa = 'hoy' | 'eventos' | 'ventas' | 'mas';

function iniciales(nombre: string): string {
  const partes = nombre.split(/[\s._-]+/).filter(Boolean);
  const dos = partes.length > 1 ? `${partes[0]![0]}${partes[1]![0]}` : nombre.slice(0, 2);
  return (dos || 'BT').toUpperCase();
}

export function personaDe(
  usuario: { name?: string | null; email?: string | null } | null | undefined,
  role: string | null
): Persona {
  const nombre = usuario?.name || (usuario?.email ?? '').split('@')[0] || '';
  return {
    iniciales: iniciales(nombre),
    nombre: nombre || 'Mi cuenta',
    puesto: role && isKnownRole(role) ? ROLE_LABELS[role] : (role ?? ''),
    href: '/dashboard?vista=mas',
  };
}

export function navegacionDe(modulos: ReadonlySet<Modulo>, activa: Activa): ItemNav[] {
  return [
    ...(modulos.has('admin.hoy')
      ? [{ href: '/dashboard', texto: 'Hoy', glifo: 'house' as const, activo: activa === 'hoy' }]
      : []),
    ...(modulos.has('admin.eventos')
      ? [
          {
            href: '/events',
            texto: 'Eventos',
            glifo: 'calendar-star' as const,
            activo: activa === 'eventos',
          },
        ]
      : []),
    ...(modulos.has('taquilla.vender')
      ? [{ href: `${TAQUILLA_URL}/venta`, texto: 'Vender', glifo: 'ticket' as const }]
      : []),
    ...(modulos.has('admin.ordenes')
      ? [
          {
            href: '/orders',
            texto: 'Ventas',
            glifo: 'receipt' as const,
            activo: activa === 'ventas',
          },
        ]
      : []),
    {
      href: '/dashboard?vista=mas',
      texto: 'Más',
      glifo: 'squares-four',
      activo: activa === 'mas',
    },
  ];
}
