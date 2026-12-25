/**
 * Dos clases de tráfico para el limitador (tienda en grande, 25-12-2026): las lecturas públicas de la tienda
 * (cartelera, ficha, disponibilidad) con un techo amplio, porque van en caché y muchos compradores comparten IP;
 * todo lo demás —sesión, códigos, apartar, ordenar, pagar— con el estricto de siempre.
 *
 * La lista es cerrada y por controlador y método, no por texto de la URL: una ruta nueva nace estricta.
 */
import type { ExecutionContext, Type } from '@nestjs/common';
import { AppConfigController } from './modules/app-config/app-config.controller';
import { DiscoveryController } from './modules/discovery/discovery.controller';
import { InventoryController } from './modules/inventory/inventory.controller';
import { MembershipBuyerController } from './modules/memberships/membership-buyer.controller';
import { TenantController } from './modules/tenant/tenant.controller';

const PUBLIC_READS = new Map<Type<unknown>, ReadonlySet<string> | 'all'>([
  [DiscoveryController, 'all'],
  [InventoryController, methods<InventoryController>('availability', 'seats')],
  [TenantController, methods<TenantController>('current')],
  [AppConfigController, methods<AppConfigController>('config')],
  [MembershipBuyerController, methods<MembershipBuyerController>('publicPlans')],
]);

/** Si un método cambia de nombre, falla al compilar. */
function methods<T>(...names: (keyof T & string)[]): ReadonlySet<string> {
  return new Set(names);
}

export function isPublicRead(context: ExecutionContext): boolean {
  const { method } = context.switchToHttp().getRequest<{ method?: string }>();
  if (method !== 'GET' && method !== 'HEAD') return false;
  const allowed = PUBLIC_READS.get(context.getClass());
  return allowed === 'all' || !!allowed?.has(context.getHandler().name);
}

/** Límite de un nivel según el tráfico; la lectura pública nunca queda por debajo de lo estricto. */
export function rateLimit(strict: number, publicRead: number) {
  return (context: ExecutionContext): number =>
    isPublicRead(context) ? Math.max(publicRead, strict) : strict;
}
