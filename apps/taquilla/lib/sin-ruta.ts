/**
 * 404 sin `code` = el API es anterior y no tiene esa ruta: se sigue como antes. Con `code` es un «no» del servidor (la
 * terminal o el turno no existen) y no se sigue como si nada.
 */
export function esRutaQueFalta(error: unknown): boolean {
  const e = error as { status?: unknown; body?: { code?: unknown } | null } | null | undefined;
  return e?.status === 404 && !e.body?.code;
}
