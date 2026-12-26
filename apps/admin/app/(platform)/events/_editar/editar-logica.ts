// Lógica pura de «Editar evento»: qué campos pertenecen a cada pestaña, cuáles cambiaron sin guardar y qué dice
// cada validación. Sin React ni red: se prueba sola y la pantalla solo la pinta.

export type FormState = {
  title: string;
  description: string;
  imageUrl: string;
  category: string;
  rating: string;
  venueId: string;
  startDate: string;
  doorsAt: string;
  salesStartAt: string;
  salesEndAt: string;
  totalCapacity: string;
  allowResale: boolean;
  transferAllowed: boolean;
  refundable: boolean;
  resaleMaxPercent: string;
  resaleDeadline: string;
  refundDeadline: string;
  transferDeadline: string;
  /** Edad mínima para entrar; vacío = todas las edades. */
  minAge: string;
  /** Edad desde la que se paga boleto; vacío = no se publica. */
  ticketFromAge: string;
  /** Condiciones de reembolso que lee el comprador. */
  refundTerms: string;
  capacityExplanation: string;
};

/** Pestañas que se guardan con el botón de la página (las de artistas y tipos se guardan solas). */
export type SeccionGuardable = 'basics' | 'schedule' | 'policies';

/** Qué campos del formulario guarda cada pestaña. */
export const CAMPOS_POR_SECCION: Record<SeccionGuardable, readonly (keyof FormState)[]> = {
  basics: [
    'title',
    'description',
    'imageUrl',
    'category',
    'rating',
    'venueId',
    'totalCapacity',
    'capacityExplanation',
  ],
  schedule: ['startDate', 'doorsAt', 'salesStartAt', 'salesEndAt'],
  policies: [
    'allowResale',
    'transferAllowed',
    'refundable',
    'resaleMaxPercent',
    'resaleDeadline',
    'refundDeadline',
    'transferDeadline',
    'minAge',
    'ticketFromAge',
    'refundTerms',
  ],
};

const SECCIONES: readonly SeccionGuardable[] = ['basics', 'schedule', 'policies'];

/** Pestañas con cambios sin guardar: las que tienen algún campo distinto del que trajo el servidor. */
export function seccionesModificadas(form: FormState, base: FormState): SeccionGuardable[] {
  return SECCIONES.filter((seccion) =>
    CAMPOS_POR_SECCION[seccion].some((campo) => form[campo] !== base[campo])
  );
}

/**
 * Tras guardar una pestaña se vuelve a leer el evento. Lo que se tecleó en las OTRAS pestañas y sigue sin guardar
 * se conserva; lo de la pestaña guardada (y todo, si `conservar` es falso) toma lo que dice el servidor.
 */
export function formularioTrasGuardar(
  nuevo: FormState,
  actual: FormState,
  anterior: FormState,
  guardada: SeccionGuardable | null,
  conservar = true
): FormState {
  if (!conservar) return nuevo;
  const resultado: Record<string, unknown> = { ...nuevo };
  for (const seccion of seccionesModificadas(actual, anterior)) {
    if (seccion === guardada) continue;
    for (const campo of CAMPOS_POR_SECCION[seccion]) resultado[campo] = actual[campo];
  }
  return resultado as FormState;
}

/** Entero de 0 a 99 o vacío; igual que valida el API. */
export function ageError(value: string): string | undefined {
  if (value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? undefined : 'Escribe una edad de 0 a 99.';
}

/** Convierte lo tecleado en un campo de fecha a un instante (o null si no es una fecha válida). */
export type ALInstante = (campo: string) => Date | null;

export function validarSeccion(
  seccion: SeccionGuardable,
  form: FormState,
  aInstante: ALInstante
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (seccion === 'basics') {
    if (form.title.trim().length < 3) errors.title = 'El título necesita al menos 3 caracteres.';
    if (!form.venueId) errors.venueId = 'Elige un recinto.';
    // La imagen no estorba para guardar el título o el cupo; la lista de «Publicar» sí la pide antes de salir a la venta.
    if (form.imageUrl.trim() && !/^(https?:\/\/|\/)/i.test(form.imageUrl.trim())) {
      errors.imageUrl = 'La dirección de la imagen empieza con https:// o con /.';
    }
    const capacity = Number(form.totalCapacity);
    if (!Number.isInteger(capacity) || capacity <= 0) {
      errors.totalCapacity = 'Indica un cupo mayor que cero.';
    }
    // Esta nota vive y se guarda en «Datos»: se valida ahí, donde se ve el error.
    if (form.capacityExplanation.trim() && form.capacityExplanation.trim().length < 20) {
      errors.capacityExplanation = 'La explicación necesita al menos 20 caracteres.';
    }
  }
  if (seccion === 'schedule') {
    if (!form.startDate) errors.startDate = 'Indica fecha y hora de inicio.';
    else if (!aInstante(form.startDate)) {
      errors.startDate = 'Fecha de inicio inválida.';
    }
    if (form.salesStartAt && form.salesEndAt) {
      const start = aInstante(form.salesStartAt);
      const end = aInstante(form.salesEndAt);
      if (start && end && end <= start) {
        errors.salesEndAt = 'La venta no puede cerrar antes de abrir.';
      }
    }
    if (form.salesEndAt && form.startDate) {
      const end = aInstante(form.salesEndAt);
      const start = aInstante(form.startDate);
      if (start && end && end > start) {
        errors.salesEndAt = 'La venta no puede cerrar después del inicio.';
      }
    }
  }
  if (seccion === 'policies') {
    const condiciones = form.refundTerms.trim().length;
    if (condiciones && condiciones < 20) {
      errors.refundTerms = 'Escribe al menos 20 caracteres o deja el campo vacío.';
    }
    if (form.resaleMaxPercent !== '') {
      const pct = Number(form.resaleMaxPercent);
      if (!Number.isFinite(pct) || pct <= 0 || pct > 5) {
        errors.resaleMaxPercent = 'El tope de reventa va de 0.01 a 5 (p. ej. 1.2 = 120%).';
      }
    }
    const minAgeError = ageError(form.minAge);
    if (minAgeError) errors.minAge = minAgeError;
    const fromAgeError = ageError(form.ticketFromAge);
    if (fromAgeError) errors.ticketFromAge = fromAgeError;
  }
  return errors;
}

/** Secciones de la edición y sus textos en la dirección (`?seccion=horarios`). */
export type SeccionEdicion = 'basics' | 'schedule' | 'policies' | 'artists' | 'buyers' | 'publish';

const PARAMETROS: Record<string, SeccionEdicion> = {
  datos: 'basics',
  horarios: 'schedule',
  politicas: 'policies',
  artistas: 'artists',
  tipos: 'buyers',
  publicar: 'publish',
};

export function seccionDeParametro(valor: string | null): SeccionEdicion {
  return (valor && PARAMETROS[valor]) || 'basics';
}

/** Lo contrario: el texto de la dirección de cada pestaña. */
export function parametroDeSeccion(seccion: SeccionEdicion): string {
  return Object.entries(PARAMETROS).find(([, valor]) => valor === seccion)?.[0] ?? 'datos';
}
