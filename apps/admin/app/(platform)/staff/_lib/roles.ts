import type { BadgeTone } from '@boletera/ui';

/** Roles invitables vía `POST /organization/:id/team`. */
export const TEAM_ROLE_VALUES = [
  'ADMIN',
  'PROMOTER',
  'FINANCE',
  'VENUE_MANAGER',
  'TAQUILLA',
  'SCANNER',
] as const;

export type TeamRole = (typeof TEAM_ROLE_VALUES)[number];

export type RoleOption = {
  value: TeamRole;
  label: string;
  summary: string;
  tone: BadgeTone;
  permissions: readonly string[];
};

export const TEAM_ROLES: readonly RoleOption[] = [
  {
    value: 'ADMIN',
    label: 'Administrador',
    summary: 'Todo el panel de la organización',
    tone: 'accent',
    permissions: [
      'Eventos',
      'Inventario',
      'Equipo',
      'Facturación',
      'Auditoría',
      'Socios comerciales',
    ],
  },
  {
    value: 'PROMOTER',
    label: 'Promotor',
    summary: 'Entra a su portal con sus eventos',
    tone: 'info',
    permissions: ['Eventos', 'Precios', 'Campañas', 'Reportes', 'Socios comerciales'],
  },
  {
    value: 'FINANCE',
    label: 'Finanzas',
    summary: 'Órdenes, reembolsos y reportes; consulta liquidaciones y facturación',
    tone: 'info',
    permissions: ['Órdenes', 'Reembolsos', 'Reportes', 'Liquidaciones', 'Facturación'],
  },
  {
    value: 'VENUE_MANAGER',
    label: 'Gestor de recinto',
    summary: 'Recintos, mapas y aforo',
    tone: 'success',
    permissions: ['Venues', 'Mapas', 'Aforo', 'Scanner'],
  },
  {
    value: 'TAQUILLA',
    label: 'Taquilla',
    summary: 'Vende en ventanilla',
    tone: 'warning',
    permissions: ['POS', 'Órdenes', 'Clientes'],
  },
  {
    value: 'SCANNER',
    label: 'Escáner',
    summary: 'Revisa boletos en la puerta',
    tone: 'neutral',
    permissions: ['Acceso', 'Validación offline'],
  },
];

const ROLE_BY_VALUE = new Map<string, RoleOption>(TEAM_ROLES.map((role) => [role.value, role]));

export function isTeamRole(value: string): value is TeamRole {
  return ROLE_BY_VALUE.has(value);
}

export function roleLabel(role: string): string {
  return ROLE_BY_VALUE.get(role)?.label ?? role;
}

export function roleTone(role: string): BadgeTone {
  return ROLE_BY_VALUE.get(role)?.tone ?? 'neutral';
}

export function rolePermissions(role: string): readonly string[] {
  return ROLE_BY_VALUE.get(role)?.permissions ?? [];
}

export function roleSummary(role: string): string {
  return ROLE_BY_VALUE.get(role)?.summary ?? 'Rol personalizado';
}
