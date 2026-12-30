import type { IconName } from '@/components/shell/icons';
import { hasAnyCapability, type Capability } from '@/lib/permissions';

/**
 * Menú del backoffice: siete secciones cortas de la boletera y, con un evento abierto, las secciones de
 * ese evento. Lo que es de un evento (órdenes, inventario, precios, puertas, liquidación) se abre desde el
 * evento, no desde el menú general. Ninguna ruta se quita: las entradas `hidden` conservan su pantalla y su
 * permiso. Cada entrada declara la capacidad que la abre; una sección sin entradas visibles no se pinta.
 */

export type IndexItem = {
  id: string;
  label: string;
  href: string;
  /** Basta con una de estas capacidades. Vacío = cualquier rol con acceso. */
  caps?: Capability[];
  /** Solo SUPER_ADMIN (herramientas de toda la plataforma). */
  superAdminOnly?: boolean;
  /**
   * Fuera del menú. La pantalla sigue viva y con su permiso, pero se llega desde el evento o desde otra
   * pantalla. Regla de Adam (13-12-2026): «que cada evento se gestione como por separado» y «solamente la
   * información que te debe demostrar, no relleno».
   */
  hidden?: boolean;
  /**
   * Pantalla oculta que se llega desde otra del menú: mientras está abierta, el menú marca a esa pantalla
   * visible en lugar de dejar la sección encendida sin ningún hijo activo.
   */
  parent?: string;
  /** No va como pestaña del teléfono: ya es un botón de la pantalla (p. ej. «Crear evento» en Eventos). */
  notTab?: boolean;
};

export type IndexGroup = {
  id: string;
  label: string;
  items: IndexItem[];
};

export type IndexSection = {
  id: string;
  label: string;
  icon: IconName;
  items: IndexItem[];
};

export const SECTIONS: IndexSection[] = [
  {
    id: 'inicio',
    label: 'Inicio',
    icon: 'home',
    items: [
      { id: 'tablero', label: 'Tablero', href: '/dashboard', caps: ['dashboard.view'] },
      { id: 'lo-tuyo', label: 'Mis pendientes', href: '/lo-tuyo', caps: ['dashboard.view'] },
      { id: 'analitica', label: 'Analítica', href: '/analytics', caps: ['analytics.view'] },
      {
        id: 'ia',
        label: 'Asistente e IA',
        href: '/ai',
        caps: ['analytics.view'],
        hidden: true,
        parent: 'tablero',
      },
      { id: 'calendario', label: 'Calendario', href: '/calendar', caps: ['events.manage'] },
    ],
  },
  {
    id: 'eventos',
    label: 'Eventos',
    icon: 'events',
    items: [
      { id: 'lista', label: 'Todos los eventos', href: '/events', caps: ['events.view'] },
      {
        id: 'nuevo',
        label: 'Crear evento',
        href: '/events/new',
        caps: ['events.manage'],
        notTab: true,
      },
      {
        id: 'series',
        label: 'Varias fechas',
        href: '/events/series',
        caps: ['events.view'],
      },
      { id: 'artistas', label: 'Artistas', href: '/artistas', caps: ['artists.view'] },
      { id: 'promotores', label: 'Promotores', href: '/promotores', caps: ['org.manage'] },
      {
        id: 'inventario',
        label: 'Inventario',
        href: '/inventory',
        caps: ['inventory.monitor'],
        hidden: true,
        parent: 'lista',
      },
      {
        id: 'reservaciones',
        label: 'Apartados y bloqueos',
        href: '/reservations',
        caps: ['inventory.operate'],
        hidden: true,
        parent: 'lista',
      },
      {
        id: 'precios',
        label: 'Precios',
        href: '/pricing',
        caps: ['events.view'],
        hidden: true,
        parent: 'lista',
      },
    ],
  },
  {
    id: 'recintos',
    label: 'Recintos y planos',
    icon: 'mapPin',
    items: [
      { id: 'recinto', label: 'Recintos', href: '/venues', caps: ['venues.view'] },
      { id: 'mapa', label: 'Planos de butacas', href: '/maps', caps: ['venues.editMap'] },
      {
        id: 'puerta',
        label: 'Acceso y puertas',
        href: '/access-control',
        caps: ['safety.view'],
        hidden: true,
      },
      // Visible: solo se llegaba por el rayo de «Modo día del evento» (revisión r14).
      { id: 'escaner', label: 'Escáner', href: '/scanner', caps: ['access.scan'] },
      {
        id: 'egress',
        label: 'Salida y aforo',
        href: '/reports/egress',
        caps: ['safety.view'],
        hidden: true,
      },
    ],
  },
  {
    id: 'ordenes',
    // Órdenes es la pantalla más usada: va primera y da nombre al módulo («Ventas»), no «Clientes».
    label: 'Ventas y clientes',
    icon: 'orders',
    items: [
      { id: 'ordenes', label: 'Órdenes', href: '/orders', caps: ['orders.view'] },
      {
        id: 'por-reembolsar',
        label: 'Por reembolsar',
        href: '/orders/refunds',
        caps: ['orders.refund'],
        hidden: true,
        parent: 'ordenes',
      },
      { id: 'crm', label: 'Clientes', href: '/crm', caps: ['marketing.manage'] },
      {
        id: 'compradores',
        label: 'Compradores anteriores',
        href: '/compradores',
        caps: ['org.manage'],
      },
      { id: 'salas', label: 'Salas y accesos', href: '/clientes', caps: ['org.manage'] },
      { id: 'reventa', label: 'Reventa', href: '/resale', caps: ['orders.view'] },
      {
        id: 'reventa-pagos',
        label: 'Reventa · Pagos a vendedores',
        href: '/resale/payouts',
        caps: ['finance.view'],
        hidden: true,
        parent: 'reventa',
      },
      { id: 'membresias', label: 'Membresías', href: '/memberships', caps: ['marketing.manage'] },
      { id: 'abonos', label: 'Abonos', href: '/season', caps: ['marketing.manage'] },
      {
        id: 'espera',
        label: 'Lista de espera',
        href: '/waitlist',
        caps: ['marketing.manage'],
        hidden: true,
      },
    ],
  },
  {
    id: 'taquilla',
    // Maqueta del panel (24-12): Taquilla es un módulo propio entre Ventas y Contabilidad: cajas, cortes y ajustes.
    label: 'Taquilla',
    icon: 'orders',
    items: [{ id: 'taquilla', label: 'Taquilla', href: '/taquilla', caps: ['boxoffice.operate'] }],
  },
  {
    id: 'finanzas',
    label: 'Contabilidad',
    icon: 'payouts',
    items: [
      {
        id: 'liquidaciones',
        label: 'Liquidaciones',
        href: '/payouts',
        caps: ['payouts.view'],
      },
      { id: 'reportes', label: 'Reportes', href: '/reports', caps: ['reports.view'] },
      {
        id: 'reembolsos',
        label: 'Reembolsos',
        href: '/dinero/reembolsos',
        caps: ['orders.refund'],
      },
      {
        id: 'conciliacion',
        label: 'Conciliación',
        href: '/dinero/conciliacion',
        caps: ['finance.view'],
      },
      { id: 'comisiones', label: 'Comisiones', href: '/dinero/comisiones', caps: ['billing.view'] },
      {
        id: 'cargos',
        label: 'Conceptos de cobro',
        href: '/dinero/cargos',
        caps: ['billing.view'],
      },
      { id: 'iva', label: 'IVA', href: '/dinero/iva', caps: ['billing.view'] },
      { id: 'facturacion', label: 'Facturación', href: '/billing/cfdi', caps: ['billing.view'] },
      { id: 'fraude', label: 'Fraude y riesgo', href: '/fraud', caps: ['risk.view'], hidden: true },
      {
        id: 'pagos',
        label: 'Pasarela de pago',
        href: '/settings/payments',
        superAdminOnly: true,
        hidden: true,
      },
    ],
  },
  {
    id: 'mercadotecnia',
    label: 'Promoción y sitio',
    icon: 'campaigns',
    items: [
      {
        id: 'descuentos',
        label: 'Campañas y descuentos',
        href: '/campaigns',
        caps: ['marketing.manage'],
      },
      {
        id: 'canales',
        label: 'Canales de venta',
        href: '/channels',
        caps: ['marketing.manage'],
        hidden: true,
      },
      {
        id: 'patrocinios',
        label: 'Patrocinios',
        href: '/sponsorships',
        caps: ['marketing.manage'],
        hidden: true,
      },
      {
        id: 'partners',
        label: 'Socios comerciales',
        href: '/partners',
        caps: ['org.manage'],
        hidden: true,
      },
      {
        id: 'automatizaciones',
        label: 'Automatizaciones',
        href: '/automations',
        caps: ['marketing.manage'],
      },
      {
        id: 'contenido',
        label: 'Contenido del sitio',
        href: '/settings/content',
        caps: ['settings.branding'],
      },
    ],
  },
  {
    id: 'equipo',
    label: 'Equipo',
    icon: 'team',
    items: [
      // Regla de Adam (12-12-2026): la boletera es una sola, propia, con dos dominios. Fuera del menú lo que era
      // de plataforma para clientes: organización activa, marca, llaves de API, plan y módulos y la bitácora
      // suelta. Las páginas siguen existiendo por si se necesitan; los promotores se dan de alta en cada evento.
      { id: 'equipo', label: 'Equipo', href: '/staff', caps: ['org.manage'] },
      {
        id: 'organizacion',
        label: 'Organización',
        href: '/settings/organization',
        caps: ['org.manage'],
      },
      {
        id: 'integraciones',
        label: 'Integraciones',
        href: '/integrations',
        caps: ['org.manage'],
        hidden: true,
      },
      { id: 'control', label: 'Control global', href: '/platform/control', superAdminOnly: true },
      {
        id: 'salud',
        label: 'Salud operativa',
        href: '/platform/health',
        superAdminOnly: true,
        hidden: true,
      },
    ],
  },
];

export function canSeeItem(role: string | null | undefined, item: IndexItem): boolean {
  if (item.superAdminOnly) return role === 'SUPER_ADMIN';
  if (!item.caps || item.caps.length === 0) return true;
  return hasAnyCapability(role, item.caps);
}

/** Secciones de la organización con solo las entradas que el rol puede abrir. */
export function sectionsForRole(role: string | null | undefined): IndexSection[] {
  return SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.hidden && canSeeItem(role, item)),
  })).filter((section) => section.items.length > 0);
}

export function eventIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 3 && parts[0] === 'events' && parts[2] === 'cancel') return parts[1] ?? null;
  if (parts.length !== 2 || parts[0] !== 'events') return null;
  if (parts[1] === 'new' || parts[1] === 'series') return null;
  return parts[1] ?? null;
}

/** Secciones del evento abierto. Las seis de la maqueta primero; el resto después. */
export function eventItems(eventId: string): { main: IndexItem[]; more: IndexItem[] } {
  const base = `/events/${eventId}`;
  return {
    main: [
      { id: 'evento', label: 'Resumen', href: `${base}?seccion=evento` },
      {
        id: 'numeros',
        label: 'Ventas y margen',
        href: `${base}?seccion=numeros`,
        caps: ['finance.view'],
      },
      {
        id: 'ordenes-evento',
        label: 'Órdenes',
        href: `/orders?evento=${eventId}`,
        caps: ['orders.view'],
      },
      {
        id: 'apartados',
        label: 'Inventario',
        href: `${base}?seccion=apartados`,
        caps: ['inventory.monitor', 'inventory.operate'],
      },
      { id: 'zonas', label: 'Precios', href: `${base}?seccion=zonas` },
      { id: 'fases', label: 'Preventas y códigos', href: `${base}?seccion=fases` },
      {
        id: 'puerta-evento',
        label: 'Acceso y puertas',
        href: '/access-control',
        caps: ['safety.view'],
      },
      {
        id: 'liquidacion-evento',
        label: 'Liquidación',
        href: '/payouts',
        caps: ['payouts.view'],
      },
    ],
    more: [
      {
        id: 'promotores',
        label: 'Promotores',
        href: `${base}?seccion=promotores`,
        caps: ['org.manage'],
      },
      { id: 'agenda', label: 'Agenda', href: `${base}?seccion=agenda` },
      { id: 'canales', label: 'Canales', href: `${base}?seccion=canales` },
      {
        id: 'operacion',
        label: 'Operación en vivo',
        href: `${base}?seccion=operacion`,
        caps: ['events.manage'],
      },
      { id: 'cumplimiento', label: 'Publicación', href: `${base}?seccion=cumplimiento` },
      {
        id: 'edicion',
        label: 'Edición y artistas',
        href: `${base}/edit`,
        caps: ['events.manage', 'artists.view'],
      },
      {
        id: 'cancelar',
        label: 'Cancelación',
        href: `${base}/cancel`,
        caps: ['events.manage'],
      },
    ],
  };
}

/** Compatibilidad: grupos planos (evento + secciones) para quien los pida. */
export function indexGroups(eventId: string | null, role?: string | null): IndexGroup[] {
  const groups: IndexGroup[] = sectionsForRole(role).map((section) => ({
    id: section.id,
    label: section.label,
    items: section.items,
  }));
  if (!eventId) return groups;
  const ev = eventItems(eventId);
  return [{ id: 'evento', label: 'Este evento', items: [...ev.main, ...ev.more] }, ...groups];
}

/** Ruta → entrada activa del menú. */
export function activeIndexId(pathname: string, section: string | null): string | null {
  const eventId = eventIdFromPath(pathname);
  if (eventId && pathname.endsWith('/cancel')) return 'cancelar';
  if (eventId) return section ?? 'evento';
  if (pathname === '/settings/content') return 'contenido';
  let best: { id: string; len: number } | null = null;
  for (const group of SECTIONS) {
    for (const item of group.items) {
      const href = item.href;
      if (pathname === href || pathname.startsWith(`${href}/`)) {
        if (!best || href.length > best.len) best = { id: item.id, len: href.length };
      }
    }
  }
  if (best) return best.id;
  const venueMap = pathname.split('/').filter(Boolean);
  if (
    venueMap.length === 3 &&
    venueMap[0] === 'venues' &&
    (venueMap[2] === 'map' || venueMap[2] === '3d')
  ) {
    return 'mapa';
  }
  return null;
}

/**
 * Entrada del menú que se pinta como activa: la de la ruta, o, si esa pantalla está oculta del menú, la pantalla
 * visible de la que cuelga (`parent`). Sin padre queda la oculta: la sección se enciende y ningún hijo.
 */
export function visibleActiveId(pathname: string, section: string | null): string | null {
  const id = activeIndexId(pathname, section);
  if (!id || eventIdFromPath(pathname)) return id;
  const item = SECTIONS.flatMap((group) => group.items).find((entry) => entry.id === id);
  return item?.hidden && item.parent ? item.parent : id;
}

/** Sección de la organización que contiene la ruta actual. */
export function activeSectionId(pathname: string): string | null {
  if (eventIdFromPath(pathname)) return 'eventos';
  const id = activeIndexId(pathname, null);
  if (!id) return null;
  return SECTIONS.find((section) => section.items.some((item) => item.id === id))?.id ?? null;
}
