/**
 * Datos del operador que usan el aviso de privacidad, los términos y la página para eliminar la cuenta.
 *
 * Todo dato que solo puede dar el dueño del negocio vive AQUÍ y en ningún otro lado: para publicar basta con llenar
 * los `null`. Mientras quede alguno, las páginas legales muestran el aviso de borrador (también en producción) con la
 * lista de lo que falta, en vez de enseñar corchetes como «[X]» o «[soporte@dominio.mx]» sin explicación.
 *
 * Lista para el dueño: docs/legal/DATOS-PENDIENTES.md.
 */
export type DatoLegal = {
  /** Lo que se publica. `null` = falta que el dueño lo dé. */
  valor: string | null;
  /** Cómo se lee el hueco mientras falta (en la página y en la lista de pendientes). */
  falta: string;
};

function dato(valor: string | null, falta: string): DatoLegal {
  return { valor, falta };
}

export const DATOS_LEGALES = {
  razonSocial: dato(null, 'razón social o nombre del responsable'),
  domicilio: dato(
    null,
    'domicilio completo (calle, número, colonia, código postal, ciudad y estado)'
  ),
  correoSoporte: dato(null, 'correo de atención a clientes'),
  correoPrivacidad: dato(null, 'correo para datos personales y derechos ARCO'),
  telefono: dato(null, 'teléfono de atención'),
  horario: dato(null, 'días y horario de atención'),
  diasReembolsoCancelacion: dato(null, 'días hábiles para reembolsar si se cancela el evento'),
  diasReembolsoReprogramacion: dato(
    null,
    'días naturales para pedir reembolso si el evento cambia'
  ),
  diasRespuesta: dato(null, 'días hábiles para responder una solicitud de reembolso'),
  cargoServicioCancelacion: dato(
    null,
    'si el cargo por servicio se devuelve cuando se cancela el evento'
  ),
  procesadorPago: dato('CentumPay (Efevoo)', 'procesador de pagos'),
  proveedoresExtranjero: dato(
    null,
    'si algún proveedor (servidores, correo, facturación) guarda datos fuera de México'
  ),
  registroProfeco: dato(
    null,
    'número de registro del contrato de adhesión ante PROFECO, si aplica'
  ),
} satisfies Record<string, DatoLegal>;

export type ClaveLegal = keyof typeof DATOS_LEGALES;

/** El valor publicado, o el hueco legible («[pendiente: …]») mientras falta. */
export function legal(clave: ClaveLegal): string {
  const d = DATOS_LEGALES[clave];
  return d.valor ?? `[pendiente: ${d.falta}]`;
}

/** ¿Ya está el dato? Para ocultar un renglón entero mientras no exista. */
export function hayDato(clave: ClaveLegal): boolean {
  return DATOS_LEGALES[clave].valor !== null;
}

/** Lo que falta de una lista de claves (lo que usa cada página). */
export function pendientes(claves: readonly ClaveLegal[]): string[] {
  return claves.filter((c) => DATOS_LEGALES[c].valor === null).map((c) => DATOS_LEGALES[c].falta);
}
