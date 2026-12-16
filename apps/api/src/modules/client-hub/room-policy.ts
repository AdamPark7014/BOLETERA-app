/**
 * Regla de las salas (docs/SALAS-Y-ACCESOS.md §1–3). Funciones puras: el servicio las aplica a todo lo que lee y
 * escribe, y un hilo que no pasa `canSeeThread` no existe para quien pide (404).
 *
 * DIRECCION ve todo. CUENTA (equipo de Black Ticket) ve todos los hilos de las salas donde es miembro y es el puente:
 * CLIENTE y CAMPO no se ven entre sí salvo que alguien de Black Ticket abra o comparta un hilo a ambos.
 */

export const CIRCLES = ['DIRECCION', 'CUENTA', 'CLIENTE', 'CAMPO'] as const;
export type Circle = (typeof CIRCLES)[number];

/** Quién pide, dentro de una sala. */
export type RoomViewer = {
  userId: string;
  circle: Circle;
  canStartThreads: boolean;
  canReply: boolean;
  /** Círculos a cuyos hilos puede responder (sus propios hilos siempre). */
  canReplyTo: Circle[];
  muted: boolean;
  active: boolean;
};

/** Lo que la regla necesita saber de un hilo. */
export type ThreadAudience = {
  createdById: string;
  creatorCircle: Circle;
  /** Círculos que lo ven; DIRECCION es implícito. */
  circles: Circle[];
  /** De CLIENTE/CAMPO solo lo ve quien lo abrió. */
  private: boolean;
  allowReplies: boolean;
};

/** Cómo comparte un hilo quien es de Black Ticket. */
export const SHARE_CHOICES = ['EQUIPO', 'CLIENTE', 'CAMPO', 'TODOS'] as const;
export type ShareChoice = (typeof SHARE_CHOICES)[number];

export type Audience = { circles: Circle[]; private: boolean; allowReplies: boolean };

export function isTeam(circle: Circle): boolean {
  return circle === 'DIRECCION' || circle === 'CUENTA';
}

export function isCircle(value: unknown): value is Circle {
  return typeof value === 'string' && (CIRCLES as readonly string[]).includes(value);
}

/** Orden fijo, sin repetidos y sin DIRECCION (siempre implícito). CUENTA siempre ve: es el puente. */
export function normalizeCircles(circles: readonly Circle[]): Circle[] {
  const set = new Set<Circle>(circles.filter(isCircle));
  set.add('CUENTA');
  return CIRCLES.filter((c) => c !== 'DIRECCION' && set.has(c));
}

/** Permisos por omisión de un miembro según su círculo (§3). */
export function defaultPermissions(
  circle: Circle
): Pick<RoomViewer, 'canStartThreads' | 'canReply' | 'canReplyTo'> {
  switch (circle) {
    case 'DIRECCION':
    case 'CUENTA':
      return { canStartThreads: true, canReply: true, canReplyTo: [...CIRCLES] };
    case 'CLIENTE':
      return {
        canStartThreads: true,
        canReply: true,
        canReplyTo: ['DIRECCION', 'CUENTA', 'CLIENTE'],
      };
    case 'CAMPO':
      return { canStartThreads: true, canReply: true, canReplyTo: ['DIRECCION', 'CUENTA'] };
  }
}

/** Audiencia con que nace un hilo; quien no es de Black Ticket no elige (§2). */
export function defaultAudience(
  creatorCircle: Circle,
  choice?: ShareChoice | null,
  allowReplies = true
): Audience {
  if (creatorCircle === 'CAMPO') return { circles: ['CUENTA'], private: true, allowReplies: true };
  if (creatorCircle === 'CLIENTE') {
    return { circles: ['CUENTA', 'CLIENTE'], private: false, allowReplies: true };
  }
  return { ...audienceFor(choice ?? 'EQUIPO'), allowReplies };
}

/** Círculos de cada opción de compartir. */
export function audienceFor(choice: ShareChoice): { circles: Circle[]; private: false } {
  const circles: Record<ShareChoice, Circle[]> = {
    EQUIPO: ['CUENTA'],
    CLIENTE: ['CUENTA', 'CLIENTE'],
    CAMPO: ['CUENTA', 'CAMPO'],
    TODOS: ['CUENTA', 'CLIENTE', 'CAMPO'],
  };
  return { circles: circles[choice], private: false };
}

/** La opción de compartir que describe a un hilo (para mostrarla); null si es un hilo privado de alguien. */
export function shareChoiceOf(
  thread: Pick<ThreadAudience, 'circles' | 'private'>
): ShareChoice | null {
  if (thread.private) return null;
  const c = new Set(thread.circles);
  if (c.has('CLIENTE') && c.has('CAMPO')) return 'TODOS';
  if (c.has('CLIENTE')) return 'CLIENTE';
  if (c.has('CAMPO')) return 'CAMPO';
  return 'EQUIPO';
}

export function canSeeThread(viewer: RoomViewer, thread: ThreadAudience): boolean {
  if (viewer.circle === 'DIRECCION') return true;
  if (!viewer.active) return false;
  if (viewer.circle === 'CUENTA') return true;
  if (thread.createdById === viewer.userId) return true;
  if (thread.private) return false;
  return thread.circles.includes(viewer.circle);
}

/** Notas internas: solo Black Ticket. */
export function canSeeMessage(viewer: RoomViewer, message: { internal: boolean }): boolean {
  return !message.internal || isTeam(viewer.circle);
}

export function canStartThread(viewer: RoomViewer): boolean {
  if (viewer.circle === 'DIRECCION') return true;
  return viewer.active && !viewer.muted && viewer.canStartThreads;
}

/** Puede escribir en este hilo (§3): lo ve, no está silenciado y le toca responder a quien lo abrió. */
export function canPost(viewer: RoomViewer, thread: ThreadAudience): boolean {
  if (!canSeeThread(viewer, thread)) return false;
  if (viewer.circle === 'DIRECCION') return true;
  if (viewer.muted || !viewer.canReply) return false;
  if (viewer.circle === 'CUENTA') return true;
  if (thread.createdById === viewer.userId) return true;
  if (!thread.allowReplies) return false;
  return viewer.canReplyTo.includes(thread.creatorCircle);
}

/** Escribir una nota que solo ve Black Ticket. */
export function canPostInternal(viewer: RoomViewer, thread: ThreadAudience): boolean {
  return isTeam(viewer.circle) && canPost(viewer, thread);
}

/** Solo Black Ticket amplía o reduce la audiencia, asigna, cambia estado y maneja miembros. */
export function canChangeAudience(viewer: RoomViewer): boolean {
  if (viewer.circle === 'DIRECCION') return true;
  return viewer.circle === 'CUENTA' && viewer.active;
}

export const canManageThread = canChangeAudience;
export const canManageMembers = canChangeAudience;

/** Quien abrió el hilo también puede marcarlo resuelto o reabrirlo. */
export function canSetStatus(viewer: RoomViewer, thread: ThreadAudience): boolean {
  if (canManageThread(viewer)) return true;
  return canSeeThread(viewer, thread) && thread.createdById === viewer.userId;
}

/**
 * A quién le toca el siguiente paso de un hilo abierto, según el círculo del último que escribió:
 * si escribió alguien de fuera, le toca a Black Ticket; si respondió Black Ticket, le toca a quien lo abrió.
 */
export function waitingOn(thread: {
  creatorCircle: Circle;
  lastAuthorCircle: Circle | null;
  status: string;
}): 'EQUIPO' | 'AUTOR' | null {
  if (thread.status === 'RESUELTO') return null;
  const last = thread.lastAuthorCircle ?? thread.creatorCircle;
  if (!isTeam(last)) return 'EQUIPO';
  return isTeam(thread.creatorCircle) ? null : 'AUTOR';
}
