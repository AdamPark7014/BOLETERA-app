// Lógica pura de Clientes, Accesos y Salas. Sin React ni `@/` en tiempo de ejecución (solo tipos): se prueba con `node --test`.
// La regla vive en la API (`/client-hub/*`): el servidor filtra qué ve cada quien; aquí solo se ordena y se agrupa.
import type { Account, ClientDetail, ThreadCard } from '@/components/salas/api';

const TIPO_CLIENTE: Record<string, string> = {
  PROMOTER: 'Promotor',
  VENUE: 'Recinto',
  BOLETERA: 'Black Ticket',
  ARTIST: 'Artista',
};

/** «Promotor · Puebla» */
export function tipoCliente(type: string, city: string | null): string {
  const tipo = TIPO_CLIENTE[type] ?? type;
  return city ? `${tipo} · ${city}` : tipo;
}

export const SALAS_VISIBLES_QUIETAS = 5;

/**
 * Primero las salas con hilos o movimiento; las quietas (0 hilos, sin actividad) se pliegan tras las primeras 5.
 * `ocultas` es cuántas quedan plegadas (0 si se pidió ver todas).
 */
export function ordenarSalas(
  eventos: readonly ClientDetail['events'][number][],
  verTodas: boolean
): { salas: ClientDetail['events'][number][]; ocultas: number } {
  const marca = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);
  const ordenadas = [...eventos].sort(
    (a, b) => b.openThreads - a.openThreads || marca(b.lastActivityAt) - marca(a.lastActivityAt)
  );
  const activas = ordenadas.filter((e) => e.openThreads > 0 || e.lastActivityAt);
  const quietas = ordenadas.filter((e) => !(e.openThreads > 0 || e.lastActivityAt));
  if (verTodas) return { salas: [...activas, ...quietas], ocultas: 0 };
  return {
    salas: [...activas, ...quietas.slice(0, SALAS_VISIBLES_QUIETAS)],
    ocultas: Math.max(quietas.length - SALAS_VISIBLES_QUIETAS, 0),
  };
}

export const SIN_SUCURSAL = 'Sin sucursal';

/** Cuentas agrupadas por sucursal (en el orden en que llegan), filtradas por nombre, usuario, correo o sucursal. */
export function agruparCuentas(
  cuentas: readonly Account[],
  consulta: string
): { sucursal: string; cuentas: Account[] }[] {
  const q = consulta.trim().toLowerCase();
  const coincide = (a: Account) =>
    !q ||
    a.label.toLowerCase().includes(q) ||
    a.username.toLowerCase().includes(q) ||
    (a.email ?? '').toLowerCase().includes(q) ||
    (a.branch ?? '').toLowerCase().includes(q);
  const mapa = new Map<string, Account[]>();
  for (const a of cuentas.filter(coincide)) {
    const clave = a.branch ?? SIN_SUCURSAL;
    mapa.set(clave, [...(mapa.get(clave) ?? []), a]);
  }
  return [...mapa.entries()].map(([sucursal, lista]) => ({ sucursal, cuentas: lista }));
}

export function resumenCuentas(cuentas: readonly Account[]): {
  total: number;
  enBoveda: number;
  deshabilitadas: number;
} {
  return {
    total: cuentas.length,
    enBoveda: cuentas.filter((a) => a.inVault).length,
    deshabilitadas: cuentas.filter((a) => !a.active).length,
  };
}

export type VistaHilos = 'abiertos' | 'resueltos';

export function hilosDe(hilos: readonly ThreadCard[], vista: VistaHilos): ThreadCard[] {
  return hilos.filter((t) =>
    vista === 'abiertos' ? t.status !== 'RESUELTO' : t.status === 'RESUELTO'
  );
}

/** Tono del punto de cada hilo: lo urgente en rojo, lo alto en ámbar, lo resuelto atenuado. */
export function tonoDeHilo(
  t: Pick<ThreadCard, 'priority' | 'status'>
): 'hecho' | 'urgente' | 'alta' | 'normal' {
  if (t.status === 'RESUELTO') return 'hecho';
  if (t.priority === 'URGENTE') return 'urgente';
  if (t.priority === 'ALTA') return 'alta';
  return 'normal';
}

export function avancePasos(pasos: readonly { done: boolean }[]): {
  hechos: number;
  total: number;
  porcentaje: number;
} {
  const hechos = pasos.filter((p) => p.done).length;
  return {
    hechos,
    total: pasos.length,
    porcentaje: pasos.length === 0 ? 0 : Math.round((hechos / pasos.length) * 100),
  };
}

/** Cuenta de nuevo ingreso: «Entró hace 3 h», o nada si nunca entró. */
export function entroTexto(
  ultimoIngreso: string | null,
  hace: (iso: string) => string
): string | null {
  return ultimoIngreso ? `Entró ${hace(ultimoIngreso)}` : null;
}
