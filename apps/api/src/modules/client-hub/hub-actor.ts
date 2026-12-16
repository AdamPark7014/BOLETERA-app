/** Quién pide (lo que JwtStrategy deja en req.user). */
export type HubActor = { sub: string; role: string; organizationId?: string | null };

/** Equipo de Black Ticket que entra como CUENTA a las salas de los eventos de su propia boletera. */
export const TEAM_ROLES = ['ADMIN', 'SUPPORT', 'FINANCE', 'TAQUILLA_ADMIN'] as const;
/** Personal de campo (taquilla, puerta, sucursal). */
export const FIELD_ROLES = ['TAQUILLA', 'TAQUILLA_SUPERVISOR', 'SCANNER'] as const;
/** Quien administra al cliente. */
export const CLIENT_ROLES = ['PROMOTER', 'VENUE_MANAGER'] as const;

/** Roles que pueden usar las salas en algún círculo. */
export const HUB_ROLES = ['SUPER_ADMIN', ...TEAM_ROLES, ...CLIENT_ROLES, ...FIELD_ROLES];

export function hasRole(actor: HubActor, roles: readonly string[]): boolean {
  return roles.includes(actor.role);
}

export function isDirection(actor: HubActor): boolean {
  return actor.role === 'SUPER_ADMIN';
}
