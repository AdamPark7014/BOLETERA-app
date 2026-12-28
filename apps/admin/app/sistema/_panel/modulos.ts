'use client';

/**
 * Qué se le enseña a esta cuenta: los módulos que manda `GET auth/me`, de la tabla única de `@boletera/shared`.
 * Mientras llegan, o sin señal, sale la misma tabla por el rol. Quien autoriza es la API.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { modulosDe, type Modulo } from '@boletera/shared';
import { adminApi } from '@/lib/api';
import { hasCapability, type Capability } from '@/lib/permissions';
import { canSeeItem, sectionsForRole } from '../../(platform)/events/_ticket/catalog';

/** Las pantallas del panel que son un módulo: ahí decide el módulo. Lo demás sigue por permiso. */
const MODULO_DE: Readonly<Record<string, Modulo>> = {
  '/dashboard': 'admin.hoy',
  '/events': 'admin.eventos',
  '/calendar': 'admin.calendario',
  '/venues': 'admin.recintos',
  '/inventory': 'admin.inventario',
  '/orders': 'admin.ordenes',
  '/orders/refunds': 'admin.reembolsos',
  '/dinero/reembolsos': 'admin.reembolsos',
  '/crm': 'admin.compradores',
  '/compradores': 'admin.compradores',
  '/reports': 'admin.reportes',
  '/payouts': 'admin.liquidaciones',
  '/dinero/conciliacion': 'admin.conciliacion',
  '/clientes': 'admin.salas',
  '/dinero/comisiones': 'admin.comisiones',
  '/dinero/cargos': 'admin.comisiones',
  '/dinero/iva': 'admin.comisiones',
  '/billing/cfdi': 'admin.facturacion',
  '/staff': 'admin.equipo',
  '/taquilla': 'admin.cajas',
  '/artistas': 'admin.artistas',
  '/promotores': 'admin.promotores',
  '/season': 'admin.abonos',
  '/settings/content': 'admin.marca',
  '/scanner': 'puerta.escanear',
};

export function useModulos(token: string | null, role: string | null): ReadonlySet<Modulo> {
  const yo = useQuery({
    queryKey: ['sistema', 'modulos', token],
    queryFn: () => adminApi<{ modules?: Modulo[] }>('/auth/me', token as string),
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return useMemo(() => new Set(yo.data?.modules ?? modulosDe(role)), [yo.data, role]);
}

/** El panel es de administración: escanear es del perfil de puerta. Lo ve quien solo tiene la puerta. */
export function escaneaAqui(modulos: ReadonlySet<Modulo>): boolean {
  return modulos.has('puerta.escanear') && !modulos.has('admin.hoy');
}

/** ¿Esta cuenta abre esa pantalla? Por su módulo y, si no es uno, por el permiso de siempre. */
export function abre(
  role: string | null,
  modulos: ReadonlySet<Modulo>,
  href: string,
  permiso: Capability
): boolean {
  const modulo = MODULO_DE[href];
  return modulo ? modulos.has(modulo) : hasCapability(role, permiso);
}

/** Todas las pantallas del panel que son de esta cuenta, agrupadas como en el catálogo. */
export function seccionesDe(role: string | null, modulos: ReadonlySet<Modulo>) {
  return sectionsForRole('SUPER_ADMIN')
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        if (i.href === '/scanner') return escaneaAqui(modulos);
        if (i.superAdminOnly) return role === 'SUPER_ADMIN';
        const modulo = MODULO_DE[i.href];
        return modulo ? modulos.has(modulo) : canSeeItem(role, i);
      }),
    }))
    .filter((g) => g.items.length > 0);
}
