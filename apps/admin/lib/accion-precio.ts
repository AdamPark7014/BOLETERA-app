/**
 * Qué dice el botón de los precios elegidos. El servidor aplica los que no piden aprobación y manda a la
 * cola los demás; «firmar» (`confirmApproval`) los publica todos de una vez, así que se nombra aparte.
 */
export function accionDePrecios(elegidas: ReadonlyArray<{ requiresApproval: boolean }>): {
  enviar: string;
  firmar: string | null;
} {
  const piden = elegidas.filter((item) => item.requiresApproval).length;
  if (piden === 0) return { enviar: 'Aplicar precios', firmar: null };
  return {
    enviar: piden === elegidas.length ? 'Pedir aprobación' : 'Aplicar y pedir aprobación',
    firmar: 'Aprobar y aplicar ahora',
  };
}

/** Lo que pasó, en palabras: «2 precios aplicados · 1 espera aprobación». */
export function resultadoDePrecios(r: {
  applied: readonly unknown[];
  pendingCreated: readonly unknown[];
  skipped: readonly unknown[];
}): string {
  const a = r.applied.length;
  const p = r.pendingCreated.length;
  const s = r.skipped.length;
  return (
    [
      a ? `${a} ${a === 1 ? 'precio aplicado' : 'precios aplicados'}` : null,
      p ? `${p} ${p === 1 ? 'espera' : 'esperan'} aprobación` : null,
      s ? `${s} sin cambio` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Sin cambios.'
  );
}
