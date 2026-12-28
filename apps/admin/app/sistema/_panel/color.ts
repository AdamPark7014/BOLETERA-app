import type { NombreGlifo } from '@boletera/ui/src/sistema';

/**
 * El color y el ícono 3D de cada módulo, los mismos en web y app. La clase `m-<ícono>` va en el marco (pinta la
 * pantalla entera) y en cada renglón de la barra; los valores viven en `color.scss`.
 */
const RUTAS: readonly (readonly [string, string])[] = [
  ['/orders/refunds', 'reembolsos'],
  ['/dinero/reembolsos', 'reembolsos'],
  ['/dashboard', 'inicio'],
  ['/events', 'eventos'],
  ['/orders', 'ordenes'],
  ['/crm', 'compradores'],
  ['/compradores', 'compradores'],
  ['/clientes', 'soporte'],
  ['/memberships', 'compradores'],
  ['/calendar', 'calendario'],
  ['/venues', 'recintos'],
  ['/maps', 'recintos'],
  ['/inventory', 'recintos'],
  ['/reports', 'reportes'],
  ['/analytics', 'reportes'],
  ['/payouts', 'liquidaciones'],
  ['/dinero/comisiones', 'cupones'],
  ['/dinero', 'liquidaciones'],
  ['/billing', 'tarjeta'],
  ['/season', 'abonos'],
  ['/campaigns', 'promotor'],
  ['/promotores', 'promotor'],
  ['/pricing', 'cupones'],
  ['/taquilla', 'taquilla'],
  ['/scanner', 'puerta'],
  ['/access-control', 'puerta'],
  ['/staff', 'equipo'],
  ['/settings/payments', 'tarjeta'],
  ['/artistas', 'eventos'],
  ['/resale', 'ordenes'],
  ['/lo-tuyo', 'reembolsos'],
  ['/automations', 'promotor'],
  ['/settings/content', 'promotor'],
];

/** El glifo de cada pantalla en la cuadrícula de «Más»: uno distinto por pantalla, sobre el color de su módulo. */
const GLIFO_DE: Readonly<Record<string, NombreGlifo>> = {
  '/lo-tuyo': 'clock',
  '/analytics': 'trend-up',
  '/calendar': 'calendar-blank',
  '/events/series': 'calendar-star',
  '/artistas': 'user-circle',
  '/promotores': 'users-three',
  '/maps': 'squares-four',
  '/access-control': 'door-open',
  '/scanner': 'qr-code',
  '/compradores': 'magnifying-glass',
  '/clientes': 'envelope-simple',
  '/resale': 'arrow-clockwise',
  '/memberships': 'ticket',
  '/taquilla': 'cube',
  '/dinero/reembolsos': 'arrow-u-up-left',
  '/dinero/conciliacion': 'check-circle',
  '/dinero/comisiones': 'seal-percent',
  '/dinero/cargos': 'receipt',
  '/dinero/iva': 'calculator',
  '/billing/cfdi': 'copy',
  '/campaigns': 'seal-percent',
  '/automations': 'clock-countdown',
  '/settings/content': 'camera',
  '/platform/control': 'sliders-horizontal',
};

export const glifoDeRuta = (ruta: string): NombreGlifo => GLIFO_DE[ruta] ?? 'gear';

export function iconoDeRuta(ruta: string): string {
  return RUTAS.find(([r]) => ruta === r || ruta.startsWith(`${r}/`))?.[1] ?? 'mas';
}
