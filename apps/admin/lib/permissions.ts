/**
 * Matriz de permisos del backoffice (principio de mínimo privilegio).
 *
 * El backoffice no tenía ninguna comprobación de rol: todo el menú se pintaba
 * para cualquier usuario autenticado y el 403 llegaba —en silencio— al abrir la
 * pantalla. Esta tabla es el espejo de cliente de los `@Roles()` del API; no
 * sustituye al guard del servidor, solo evita ofrecer lo que no se puede usar.
 *
 * Regla: si el API exige un rol para el endpoint principal de una pantalla, la
 * pantalla exige la capacidad equivalente aquí.
 */

export type Role =
  | 'CUSTOMER'
  | 'SCANNER'
  | 'TAQUILLA'
  | 'TAQUILLA_SUPERVISOR'
  | 'TAQUILLA_ADMIN'
  | 'FINANCE'
  | 'AFFILIATE'
  | 'ARTIST'
  | 'VENUE_MANAGER'
  | 'PROMOTER'
  | 'ADMIN'
  | 'SUPER_ADMIN';

export type Capability =
  /** Ver el resumen de operación. */
  | 'dashboard.view'
  /** Listar y abrir eventos. */
  | 'events.view'
  /** Crear, editar y publicar eventos. */
  | 'events.manage'
  /** Ver órdenes. */
  | 'orders.view'
  /** Reembolsar y cancelar órdenes (mueve dinero). */
  | 'orders.refund'
  /** Ver recintos y sus mapas. */
  | 'venues.view'
  /** Editar el mapa de butacas. */
  | 'venues.editMap'
  /** Bloqueos y liberaciones administrativas de inventario. */
  | 'inventory.operate'
  /** Panel en vivo del onsale. */
  | 'inventory.monitor'
  /** Analítica de promotor. */
  | 'analytics.view'
  /** Reportes de venta y manifiestos. */
  | 'reports.view'
  /** Leer las liquidaciones (generarlas y completarlas es del administrador). */
  | 'payouts.view'
  /** Conciliación, pagos de reventa y margen del evento. */
  | 'finance.view'
  /** Consultar comisiones, conceptos de cobro, IVA y facturación. */
  | 'billing.view'
  /** Canales, campañas y lista de espera. */
  | 'marketing.manage'
  /** Escaneo de acceso en puerta. */
  | 'access.scan'
  /** Punto de venta de taquilla. */
  | 'boxoffice.operate'
  /** Equipo, invitaciones y claves de API. */
  | 'org.manage'
  /** Consultar quién está en el equipo, sin cambiarlo. */
  | 'team.view'
  /** Bitácora de auditoría. */
  | 'audit.view'
  /** Configuración de pasarela de pago. */
  | 'settings.payments'
  /** Branding y ajustes de marca. */
  | 'settings.branding'
  /** Reportes de egress / seguridad. */
  | 'safety.view'
  /** Fraude y riesgo. */
  | 'risk.view'
  /** Ver el catálogo de artistas y quién se presenta en cada evento. */
  | 'artists.view'
  /** Dar de alta, editar y borrar artistas; armar el cartel del evento. */
  | 'artists.manage';

/**
 * Capacidades por rol.
 *
 * `SUPER_ADMIN` no aparece: tiene todas por definición (ver `hasCapability`).
 * `CUSTOMER` tampoco: no debería entrar al backoffice — tras el cambio de SSO
 * es el rol por defecto de quien llega sin invitación, así que se le trata
 * explícitamente como "sin acceso".
 */
const MATRIX: Record<Role, Capability[]> = {
  SUPER_ADMIN: [],
  CUSTOMER: [],

  /** Personal de puerta: solo escanear. */
  SCANNER: ['access.scan'],

  /**
   * Taquilla: vende en su app (`apps/taquilla`) y en el panel solo abre el escáner. El API le cierra
   * `admin/events`, `admin/orders`, el calendario y las alertas (403, comprobado el 20-12-2026): ofrecerle
   * Eventos u Órdenes la mandaba a una pantalla de «sin acceso» desde el primer toque.
   */
  TAQUILLA: ['boxoffice.operate', 'access.scan'],

  /**
   * Supervisor de taquilla: lo de taquilla. El API le deja reembolsar y cancelar una orden
   * (`POST /admin/orders/:id/refund|cancel`, lo que hace desde la app de taquilla), pero no listar órdenes
   * ni reembolsos: con `orders.refund` el panel le abría «Reembolsos» y caía en «sin acceso» (comprobado 20-12-2026).
   */
  TAQUILLA_SUPERVISOR: ['boxoffice.operate', 'access.scan'],

  /** Administrador de taquilla: el API le abre la caja y los cortes, igual que al supervisor. */
  TAQUILLA_ADMIN: ['boxoffice.operate', 'access.scan'],

  /**
   * Finanzas (Adam, 25-12-2026): órdenes, reembolsos, reportes y liquidaciones de su organización. Las órdenes, sin
   * códigos de boletos y sin editarlas ni cancelarlas; las liquidaciones, comisiones y facturación, de solo lectura. No le abre la conciliación.
   */
  FINANCE: [
    'dashboard.view',
    'orders.refund',
    'orders.view',
    'reports.view',
    'payouts.view',
    'billing.view',
  ],

  /** Afiliado: ningún endpoint del backoffice lo admite todavía. */
  AFFILIATE: [],

  /** Artista: ninguna ruta del API lo admite; con Eventos y Analítica en el menú caía en «sin acceso» (25-12-2026). */
  ARTIST: [],

  /** Gerente de recinto (Adam, 25-12-2026): eventos, recintos, inventario y reportes; sin órdenes ni compradores. */
  VENUE_MANAGER: [
    'dashboard.view',
    'events.view',
    'venues.view',
    'venues.editMap',
    'inventory.operate',
    'inventory.monitor',
    'safety.view',
    'access.scan',
    'reports.view',
    'artists.view',
    'team.view',
  ],

  /**
   * Promotor (regla de Adam, 12-12-2026): no usa el panel; entra a /promotor y ve solo los eventos que le dieron,
   * sin nuestro margen. El API le cierra las demás rutas.
   */
  PROMOTER: [],

  /** Administrador de la organización. */
  ADMIN: [
    'dashboard.view',
    'events.view',
    'events.manage',
    'orders.view',
    'orders.refund',
    'venues.view',
    'venues.editMap',
    'inventory.operate',
    'inventory.monitor',
    'analytics.view',
    'reports.view',
    'payouts.view',
    'finance.view',
    'billing.view',
    'marketing.manage',
    'access.scan',
    'boxoffice.operate',
    'org.manage',
    'team.view',
    'audit.view',
    'settings.payments',
    'settings.branding',
    'safety.view',
    'risk.view',
    'artists.view',
    'artists.manage',
  ],
};

/** Todas las capacidades conocidas (para `SUPER_ADMIN`). */
export const ALL_CAPABILITIES: Capability[] = [...new Set(Object.values(MATRIX).flat())];

export function isKnownRole(role: string | null | undefined): role is Role {
  return !!role && role in MATRIX;
}

export function capabilitiesFor(role: string | null | undefined): Capability[] {
  if (role === 'SUPER_ADMIN') return ALL_CAPABILITIES;
  if (!isKnownRole(role)) return [];
  return MATRIX[role];
}

export function hasCapability(role: string | null | undefined, cap: Capability): boolean {
  if (role === 'SUPER_ADMIN') return true;
  if (!isKnownRole(role)) return false;
  return MATRIX[role].includes(cap);
}

/**
 * Lo que las pantallas de Órdenes ofrecen a cada rol: lo mismo que le deja el API. Finanzas devuelve dinero, pero no
 * edita ni cancela la orden.
 */
export function orderActions(role: string | null | undefined) {
  const edita = role !== 'FINANCE';
  return {
    reembolsar: hasCapability(role, 'orders.refund'),
    reenviar: edita,
    cancelar: edita,
  };
}

export function hasAnyCapability(role: string | null | undefined, caps: Capability[]): boolean {
  return caps.some((c) => hasCapability(role, c));
}

/** ¿Este rol tiene algún acceso al backoffice? */
export function canAccessBackoffice(role: string | null | undefined): boolean {
  return capabilitiesFor(role).length > 0;
}

/**
 * Nombre legible de cada capacidad. Se usa para explicar *por qué* no se ve
 * algo: "tu rol no incluye Reembolsos" dice más que un 403 o un menú corto.
 */
export const CAPABILITY_LABELS: Record<Capability, string> = {
  'dashboard.view': 'Resumen de operación',
  'events.view': 'Ver eventos',
  'team.view': 'Consultar el equipo',
  'events.manage': 'Crear y editar eventos',
  'orders.view': 'Ver órdenes',
  'orders.refund': 'Reembolsar órdenes',
  'venues.view': 'Ver recintos',
  'venues.editMap': 'Editar mapas de butacas',
  'inventory.operate': 'Operar inventario',
  'inventory.monitor': 'Monitor de venta en vivo',
  'analytics.view': 'Analítica',
  'reports.view': 'Reportes',
  'payouts.view': 'Liquidaciones',
  'finance.view': 'Conciliación y márgenes',
  'billing.view': 'Comisiones y facturación',
  'marketing.manage': 'Marketing y canales',
  'access.scan': 'Escaneo de acceso',
  'boxoffice.operate': 'Taquilla',
  'org.manage': 'Administración de la organización',
  'audit.view': 'Bitácora de auditoría',
  'settings.payments': 'Configuración de pagos',
  'settings.branding': 'Marca',
  'safety.view': 'Seguridad y egress',
  'risk.view': 'Riesgo y fraude',
  'artists.view': 'Ver artistas',
  'artists.manage': 'Crear y editar artistas',
};

/**
 * Roles que sí tienen una capacidad dada. Sirve para decirle al usuario a quién
 * pedirle acceso en lugar de dejarlo adivinando.
 */
export function rolesWithCapability(cap: Capability): Role[] {
  return (Object.keys(MATRIX) as Role[]).filter(
    (r) => r !== 'CUSTOMER' && (r === 'SUPER_ADMIN' || MATRIX[r].includes(cap))
  );
}

/** Etiqueta legible del rol para la interfaz. */
export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super administrador',
  ADMIN: 'Administrador',
  PROMOTER: 'Promotor',
  VENUE_MANAGER: 'Gestor de recinto',
  TAQUILLA: 'Taquilla',
  TAQUILLA_SUPERVISOR: 'Supervisor de taquilla',
  TAQUILLA_ADMIN: 'Administrador de taquilla',
  FINANCE: 'Finanzas',
  AFFILIATE: 'Afiliado',
  SCANNER: 'Control de acceso',
  ARTIST: 'Artista',
  CUSTOMER: 'Cliente',
};

/**
 * Roles que se pueden invitar desde el producto.
 * Espejo de `INVITABLE_ROLES` en `apps/api/src/modules/auth/invitations.service.ts`;
 * el API rechaza cualquier otro con 400.
 */
export const INVITABLE_ROLES: Role[] = [
  'SCANNER',
  'TAQUILLA',
  'FINANCE',
  'VENUE_MANAGER',
  'PROMOTER',
  'ADMIN',
];

/**
 * Jerarquía de roles — espejo de `ROLE_RANK` en el API.
 * Nadie puede invitar por encima de su propio rango.
 */
const ROLE_RANK: Record<Role, number> = {
  CUSTOMER: 0,
  SCANNER: 1,
  TAQUILLA: 2,
  AFFILIATE: 2,
  ARTIST: 2,
  TAQUILLA_SUPERVISOR: 3,
  TAQUILLA_ADMIN: 3,
  FINANCE: 3,
  VENUE_MANAGER: 3,
  PROMOTER: 4,
  ADMIN: 5,
  SUPER_ADMIN: 6,
};

/** Roles que `inviterRole` puede otorgar (el API valida lo mismo). */
export function invitableRolesFor(inviterRole: string | null | undefined): Role[] {
  const rank = isKnownRole(inviterRole) ? ROLE_RANK[inviterRole] : 0;
  // Finanzas mueve dinero: solo la concede administración.
  return INVITABLE_ROLES.filter((r) =>
    r === 'FINANCE' ? rank >= ROLE_RANK.ADMIN : ROLE_RANK[r] <= rank
  );
}
