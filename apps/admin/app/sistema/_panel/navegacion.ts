/**
 * La barra del panel (y quién soy) en un solo lugar: la usan las pantallas del sistema único y las de siempre cuando
 * van dentro del mismo marco. Cada perfil ve solo lo suyo: la barra sale de sus módulos.
 */
import type { ItemNav, Persona } from '@boletera/ui/src/sistema';
import type { Modulo } from '@boletera/shared';
import { isKnownRole, ROLE_LABELS } from '@/lib/permissions';
import { iconoDeRuta } from './color';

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

/** Lo de cada semana, a un clic en la barra lateral de escritorio. */
const LATERAL: readonly { href: string; texto: string; glifo: ItemNav['glifo']; modulo: Modulo }[] =
  [
    { href: '/crm', texto: 'Clientes', glifo: 'users-three', modulo: 'admin.compradores' },
    { href: '/calendar', texto: 'Calendario', glifo: 'calendar-blank', modulo: 'admin.calendario' },
    { href: '/venues', texto: 'Recintos', glifo: 'map-pin', modulo: 'admin.recintos' },
    { href: '/payouts', texto: 'Dinero', glifo: 'calculator', modulo: 'admin.liquidaciones' },
    { href: '/reports', texto: 'Reportes', glifo: 'chart-bar', modulo: 'admin.reportes' },
  ];

export function navegacionDe(modulos: ReadonlySet<Modulo>, activa: Activa, ruta = ''): ItemNav[] {
  const lateral = LATERAL.filter((l) => modulos.has(l.modulo)).map((l) => ({
    href: l.href,
    texto: l.texto,
    glifo: l.glifo,
    activo: ruta === l.href || ruta.startsWith(`${l.href}/`),
    // Sin «Vender» (es del perfil de taquilla) queda lugar para Reportes en la barra del teléfono.
    soloLateral: l.href !== '/reports',
  }));
  const items: ItemNav[] = [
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
    ...lateral,
    {
      href: '/dashboard?vista=mas',
      texto: 'Módulos',
      glifo: 'squares-four',
      activo: activa === 'mas',
    },
  ];
  return items.map((i) => ({
    ...i,
    icono: i.glifo === 'squares-four' ? 'mas' : iconoDeRuta(i.href),
  }));
}
