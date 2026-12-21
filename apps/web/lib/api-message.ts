/**
 * Mensajes del API para mostrarse tal cual a la persona.
 *
 * Varios formularios (entrar, registrarse, reventa, membresías, abonos) decidían si un mensaje del servidor
 * «venía en español» buscando una vocal acentuada. Fallaba con frases correctas sin acento («Ese correo ya tiene
 * cuenta. Entra con tu contraseña.») y mostraba «No se guardó. Revisa la conexión.», y dejaba pasar en inglés lo
 * que sí traía una eñe. Aquí: se traducen los mensajes en inglés conocidos y lo que ya viene en español pasa.
 */

/** Frases en inglés que el API todavía devuelve, con su texto en español de México. */
const TRADUCCIONES: { re: RegExp; es: string }[] = [
  {
    re: /invalid or expired reset token/i,
    es: 'El enlace ya no es válido. Pide uno nuevo desde «Recuperar contraseña».',
  },
  { re: /invalid credentials/i, es: 'Correo o contraseña incorrectos.' },
  {
    re: /too many requests|throttle/i,
    es: 'Demasiados intentos. Espera un minuto e inténtalo otra vez.',
  },
  { re: /unauthorized/i, es: 'Tu sesión terminó. Vuelve a entrar.' },
  { re: /forbidden/i, es: 'No tienes permiso para hacer esto.' },
  { re: /not found/i, es: 'No lo encontramos. Revisa los datos.' },
  {
    re: /fiscal profile|before stamping/i,
    es: 'Todavía no se puede facturar esta compra: el organizador no ha configurado sus datos fiscales. Pídele la factura directamente.',
  },
];

/** Palabras que casi solo aparecen en inglés técnico; si hay una y ninguna en español, no se muestra tal cual. */
const INGLES =
  /\b(the|is|are|was|must|should|invalid|expired|failed|error|already|cannot|required|bad request|internal server|configure|before|profile|stamping|please|your|unable|missing|this|that|from|with|not)\b/i;
const ESPANOL =
  /[áéíóúñ¿¡]|\b(el|la|los|las|tu|tus|ese|esa|este|esta|ya|no|con|para|por|un|una|de|del|al|solo|debe|escribe|revisa|inicia|entra)\b/i;

/** Texto en español listo para mostrar a partir de un mensaje del API (o `fallback` si no sirve). */
export function mensajeEnEspanol(raw: unknown, fallback: string): string {
  const text = (
    Array.isArray(raw) ? raw.filter(Boolean).join('. ') : typeof raw === 'string' ? raw : ''
  ).trim();
  if (!text) return fallback;
  for (const t of TRADUCCIONES) if (t.re.test(text)) return t.es;
  if (INGLES.test(text) && !ESPANOL.test(text)) return fallback;
  return text;
}

/** Lee el cuerpo de una respuesta fallida y devuelve su mensaje en español (o `fallback`). */
export async function leerMensaje(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown };
    return mensajeEnEspanol(body.message, fallback);
  } catch {
    return fallback;
  }
}
