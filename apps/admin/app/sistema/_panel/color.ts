/**
 * El color y el ícono 3D de cada módulo, los mismos en web y app. La clase `m-<ícono>` va en el marco (pinta la
 * pantalla entera) y en cada renglón de la barra; los valores viven en `color.scss`.
 */
const RUTAS: readonly (readonly [string, string])[] = [
  ['/orders/refunds', 'reembolsos'],
  ['/dinero/reembolsos', 'reembolsos'],
  ['/dashboard', 'inicio'],
  ['/events/series', 'fechas'],
  ['/events', 'eventos'],
  ['/orders', 'ordenes'],
  ['/crm', 'compradores'],
  ['/compradores', 'personas'],
  ['/clientes', 'mensajes'],
  ['/memberships', 'membresias'],
  ['/calendar', 'calendario'],
  ['/venues', 'recintos'],
  ['/maps', 'planos'],
  ['/inventory', 'recintos'],
  ['/reports', 'reportes'],
  ['/analytics', 'analitica'],
  ['/payouts', 'liquidaciones'],
  ['/dinero/comisiones', 'cupones'],
  ['/dinero/conciliacion', 'conciliacion'],
  ['/dinero/cargos', 'conceptos'],
  ['/dinero/iva', 'iva'],
  ['/dinero', 'liquidaciones'],
  ['/billing', 'tarjeta'],
  ['/season', 'abonos'],
  ['/campaigns', 'promotor'],
  ['/promotores', 'promotores'],
  ['/pricing', 'cupones'],
  ['/taquilla', 'taquilla'],
  ['/scanner', 'escanear'],
  ['/access-control', 'puerta'],
  ['/staff', 'equipo'],
  ['/settings/payments', 'tarjeta'],
  ['/artistas', 'artistas'],
  ['/resale', 'reventa'],
  ['/lo-tuyo', 'a_atorados'],
  ['/automations', 'automatizar'],
  ['/settings/content', 'contenido'],
  ['/settings', 'ajustes'],
  ['/platform', 'plataforma'],
];

export function iconoDeRuta(ruta: string): string {
  return RUTAS.find(([r]) => ruta === r || ruta.startsWith(`${r}/`))?.[1] ?? 'mas';
}
