// Reglas de Equipo (v5): quién puede cambiar a quién, qué roles se ofrecen y cómo se leen las personas.
// Sin React ni alias de rutas: se prueba con `node --test`.
import { rec, texto } from '../../_listas/leer.ts';

/** Nombres de `UserRole` (los mismos que en la API). No agrega roles. */
export const NOMBRE_ROL: Record<string, string> = {
  CUSTOMER: 'Cliente',
  PROMOTER: 'Promotor',
  VENUE_MANAGER: 'Gestor de recinto',
  ARTIST: 'Artista',
  ADMIN: 'Administrador',
  SUPER_ADMIN: 'Super administrador',
  TAQUILLA: 'Taquilla',
  TAQUILLA_SUPERVISOR: 'Supervisor de taquilla',
  TAQUILLA_ADMIN: 'Admin de taquilla',
  SCANNER: 'Escáner',
  FINANCE: 'Finanzas',
  MARKETING: 'Marketing',
  SUPPORT: 'Soporte',
  AUDITOR: 'Auditor',
  AFFILIATE: 'Afiliado',
};

export const ROLES: readonly string[] = Object.keys(NOMBRE_ROL);

/**
 * Espejo de `ROLE_RANK` en apps/api/src/modules/organization/team-role.ts. La API responde 403 a lo que esta tabla no
 * ofrece: nadie concede por encima de su rango, nadie toca a alguien de su rango o mayor, solo SUPER_ADMIN concede o
 * toca SUPER_ADMIN, y nadie se cambia su propio rol.
 */
export const RANGO: Record<string, number> = {
  CUSTOMER: 0,
  AFFILIATE: 1,
  SCANNER: 1,
  TAQUILLA: 2,
  ARTIST: 2,
  SUPPORT: 2,
  TAQUILLA_SUPERVISOR: 3,
  TAQUILLA_ADMIN: 3,
  MARKETING: 3,
  AUDITOR: 3,
  VENUE_MANAGER: 3,
  FINANCE: 4,
  PROMOTER: 4,
  ADMIN: 5,
  SUPER_ADMIN: 6,
};

export function rangoDe(rol: string | null | undefined): number {
  return rol && rol in RANGO ? RANGO[rol]! : 0;
}

export function nombreRol(rol: string): string {
  return NOMBRE_ROL[rol] ?? rol;
}

export function esRolDelCatalogo(rol: string): boolean {
  return rol in NOMBRE_ROL;
}

/** Roles que quien mira puede asignar: nunca por encima de su rango. */
export function rolesQueSePuedenDar(
  rolDeQuienMira: string | null
): { value: string; label: string }[] {
  const esSuper = rolDeQuienMira === 'SUPER_ADMIN';
  return ROLES.filter(
    (r) =>
      esSuper ||
      // Finanzas mueve dinero: solo la concede administración.
      (r === 'FINANCE'
        ? rolDeQuienMira === 'ADMIN'
        : r !== 'SUPER_ADMIN' && rangoDe(r) <= rangoDe(rolDeQuienMira))
  ).map((r) => ({
    value: r,
    label: nombreRol(r),
  }));
}

export type Persona = {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  rol: string;
  /** `false` = dada de baja: no puede entrar, pero su cuenta y su historial se conservan. */
  activa: boolean;
  /** Última vez que entró al sistema; null si nunca. */
  entro: string | null;
};

export function nombreCompleto(p: Pick<Persona, 'nombre' | 'apellido'>): string {
  return `${p.nombre} ${p.apellido}`.trim();
}

export function puedeModificar(
  rolDeQuienMira: string | null,
  idDeQuienMira: string | null,
  p: Persona
): boolean {
  if (idDeQuienMira && idDeQuienMira === p.id) return false;
  if (rolDeQuienMira === 'SUPER_ADMIN') return true;
  if (p.rol === 'SUPER_ADMIN') return false;
  return rangoDe(p.rol) < rangoDe(rolDeQuienMira);
}

/** Por qué no se puede cambiar el rol de alguien (para el candado de la fila). */
export function motivoSinCambio(
  rolDeQuienMira: string | null,
  idDeQuienMira: string | null,
  p: Persona
): string {
  if (idDeQuienMira === p.id) return 'Tu propio rol no se cambia desde aquí';
  if (puedeModificar(rolDeQuienMira, idDeQuienMira, p)) return 'Reactívala para cambiar su rol';
  return 'Tu rol no alcanza para cambiar este rol';
}

/** Las personas del equipo. Los compradores no son equipo y no entran al panel: se dejan fuera. */
export function leerPersonas(payload: unknown): Persona[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((fila) => {
    const f = rec(fila);
    const id = texto(f.id);
    const email = texto(f.email);
    const nombre = texto(f.firstName);
    const apellido = texto(f.lastName);
    const rol = texto(f.role);
    if (!id || !email || !nombre || !apellido || !rol || rol === 'CUSTOMER') return [];
    return [
      {
        id,
        email,
        nombre,
        apellido,
        rol,
        activa: f.active !== false,
        entro: texto(f.lastLogin) ?? null,
      },
    ];
  });
}

export function permisosTexto(cantidad: number): string {
  if (cantidad === 0) return 'No entra al panel';
  return `${cantidad} ${cantidad === 1 ? 'permiso' : 'permisos'}`;
}

/** Las personas cuyo rol ya cambió en el borrador (y es un rol que existe). */
export function cambiosDeRol(
  personas: readonly Persona[],
  borrador: Readonly<Record<string, string>>
): Persona[] {
  return personas.filter((p) => {
    const nuevo = borrador[p.id];
    return nuevo != null && esRolDelCatalogo(nuevo) && nuevo !== p.rol;
  });
}

export function resumenCambios(
  cambios: readonly Persona[],
  borrador: Readonly<Record<string, string>>
): string {
  return cambios.map((p) => `${nombreCompleto(p)}: ${nombreRol(borrador[p.id] ?? '')}`).join(' · ');
}

/** En el panel nuevo se dice cuántos entran: promotores y afiliados son del equipo, pero no abren el panel. */
export function textoConteoNuevo(personas: Persona[], entran: (rol: string) => boolean): string {
  const activas = personas.filter((p) => p.activa);
  const total = `${activas.length} ${activas.length === 1 ? 'persona' : 'personas'}`;
  const dentro = activas.filter((p) => entran(p.rol)).length;
  return dentro === activas.length ? total : `${total} · ${dentro} entran al panel`;
}

/** Por nombre, correo o rol, sin acentos ni mayúsculas. */
export function filtrarPersonas(personas: Persona[], q: string): Persona[] {
  const llano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const busca = llano(q);
  if (!busca) return personas;
  return personas.filter((p) =>
    llano(`${nombreCompleto(p)} ${p.email} ${nombreRol(p.rol)}`).includes(busca)
  );
}

/** Área de cada rol: agrupa la lista y le da su color a las iniciales. */
export const AREA_DE_ROL: Record<string, string> = {
  SUPER_ADMIN: 'administracion',
  ADMIN: 'administracion',
  FINANCE: 'dinero',
  PROMOTER: 'promotor',
  AFFILIATE: 'promotor',
  ARTIST: 'promotor',
  VENUE_MANAGER: 'recinto',
  TAQUILLA_ADMIN: 'taquilla',
  TAQUILLA_SUPERVISOR: 'taquilla',
  TAQUILLA: 'taquilla',
  SCANNER: 'acceso',
};
const ORDEN_ROLES = Object.keys(AREA_DE_ROL);

/** Quien administra primero y luego por área; dentro de cada rol, por nombre. */
export function ordenarPersonas(personas: Persona[]): Persona[] {
  const lugar = (p: Persona) => {
    const i = ORDEN_ROLES.indexOf(p.rol);
    return i < 0 ? ORDEN_ROLES.length : i;
  };
  return [...personas].sort(
    (a, b) =>
      lugar(a) - lugar(b) ||
      nombreCompleto(a).localeCompare(nombreCompleto(b), 'es-MX', { numeric: true })
  );
}

export function textoConteo(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'persona' : 'personas'} con acceso al panel`;
}
