// Qué botones del encabezado del plano se pueden usar. Sin React ni alias de ruta: se prueba con `node --test`.
// Reglas (iguales a las de antes de v5, solo que ahora los dos botones se ven a la vez):
// - Guardar cambios: solo con cambios sin guardar, sin guardar ya en curso, plano editable y permiso de edición.
// - Publicar inventario: solo si hay una fecha a la que publicar, el plano no tiene errores, no hay cambios sin guardar
//   (primero se guarda) y no hay otra publicación en curso.

export type EntradaAcciones = {
  /** Hay cambios sin guardar en el editor. */
  sucio: boolean;
  guardando: boolean;
  /** Plano archivado: no se edita. */
  soloLectura: boolean;
  /** Permiso `venues.editMap`. */
  puedeEditar: boolean;
  /** Fechas a las que se puede publicar el inventario. */
  fechas: number;
  /** La validación completa del plano no tiene errores. */
  sinErrores: boolean;
  /** Fecha elegida para publicar. */
  fechaElegida: string;
  publicando: boolean;
};

export type EstadoAcciones = {
  guardarDeshabilitado: boolean;
  /** Sin fechas a las que publicar el botón no se muestra (no hay nada que decirle al promotor). */
  publicarVisible: boolean;
  publicarDeshabilitado: boolean;
  /** Frase corta de por qué publicar no está disponible (para `title`); null si está disponible o no se muestra. */
  motivoPublicar: string | null;
};

export function accionesDelPlano(e: EntradaAcciones): EstadoAcciones {
  const guardarDeshabilitado = !e.sucio || e.guardando || e.soloLectura || !e.puedeEditar;
  const publicarVisible = e.fechas > 0;
  let motivoPublicar: string | null = null;
  if (publicarVisible) {
    if (!e.puedeEditar) motivoPublicar = 'Tu rol no puede publicar el inventario.';
    else if (e.sucio) motivoPublicar = 'Guarda los cambios antes de publicar el inventario.';
    else if (!e.sinErrores) motivoPublicar = 'Corrige los errores del plano para publicar.';
    else if (!e.fechaElegida) motivoPublicar = 'Elige la fecha a la que se publica.';
    else if (e.publicando) motivoPublicar = 'Publicando…';
  }
  return {
    guardarDeshabilitado,
    publicarVisible,
    publicarDeshabilitado: publicarVisible && motivoPublicar !== null,
    motivoPublicar,
  };
}
