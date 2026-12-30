/**
 * Registro en memoria de los errores que nadie esperaba (los 500 del filtro global).
 *
 * Antes solo quedaban en el registro de texto del contenedor: nadie se enteraba hasta que un cliente
 * se quejaba. Aquí se agrupan por huella (tipo de error + dónde tronó + ruta) para poder contarlos y
 * avisar. Sin servicios externos y sin base: vive en el proceso y se pierde al reiniciar; con varias
 * réplicas cada una lleva su cuenta.
 *
 * Nunca guarda el mensaje del error, el cuerpo ni la URL real: un error de Prisma trae valores de la
 * petición y una URL puede traer un enlace firmado. Solo el tipo, el archivo y el patrón de la ruta.
 */

export type ErrorVisto = {
  huella: string;
  /** Tipo del error (`TypeError`, `PrismaClientKnownRequestError`…). */
  nombre: string;
  /** Primer renglón de la pila que es código nuestro, relativo al API. */
  lugar: string;
  /** Método y patrón de la ruta (`POST /api/v1/orders/:id/pay`), nunca la URL con sus valores. */
  ruta: string;
  veces: number;
  primero: string;
  ultimo: string;
};

export type ContextoDeError = { metodo?: string; ruta?: string };

const MAX_HUELLAS = 200;
const MAX_MOMENTOS = 5_000;
const UNA_HORA_MS = 60 * 60 * 1000;

function nombreDe(exception: unknown): string {
  if (exception instanceof Error) return exception.name || 'Error';
  return typeof exception === 'object' && exception !== null ? 'Objeto' : typeof exception;
}

/** Primer renglón de la pila fuera de `node_modules`, sin la carpeta de la máquina. */
export function lugarDe(exception: unknown): string {
  const stack = exception instanceof Error ? exception.stack : undefined;
  if (!stack) return 'sin pila';
  for (const raw of stack.split('\n').slice(1)) {
    const line = raw.trim();
    if (!line.startsWith('at ') || line.includes('node_modules') || line.includes('node:')) {
      continue;
    }
    const where = line.replace(/\\/g, '/').match(/((?:src|dist)\/[^\s)]+)/);
    if (where?.[1]) return where[1];
  }
  return 'fuera del código propio';
}

export class RegistroDeErrores {
  private readonly porHuella = new Map<
    string,
    { nombre: string; lugar: string; ruta: string; veces: number; primero: number; ultimo: number }
  >();
  private momentos: number[] = [];

  anotar(exception: unknown, contexto: ContextoDeError = {}, ahora: number = Date.now()): string {
    const nombre = nombreDe(exception);
    const lugar = lugarDe(exception);
    const ruta = `${contexto.metodo ?? '?'} ${contexto.ruta ?? 'ruta desconocida'}`;
    return this.anotarDatos({ nombre, lugar, ruta }, ahora);
  }

  /** Anota algo que ya viene limpio (lo que avisan las pantallas y las apps). */
  anotarDatos(
    datos: { nombre: string; lugar: string; ruta: string },
    ahora: number = Date.now()
  ): string {
    const { nombre, lugar, ruta } = datos;
    const huella = `${nombre} · ${lugar} · ${ruta}`;

    const visto = this.porHuella.get(huella);
    if (visto) {
      visto.veces += 1;
      visto.ultimo = ahora;
    } else {
      if (this.porHuella.size >= MAX_HUELLAS) this.olvidarElMasViejo();
      this.porHuella.set(huella, { nombre, lugar, ruta, veces: 1, primero: ahora, ultimo: ahora });
    }

    this.momentos.push(ahora);
    if (this.momentos.length > MAX_MOMENTOS) this.momentos = this.momentos.slice(-MAX_MOMENTOS);
    return huella;
  }

  /** Cuántos errores hubo en los últimos `ventanaMs`. */
  recientes(ventanaMs: number, ahora: number = Date.now()): number {
    const desde = ahora - ventanaMs;
    this.momentos = this.momentos.filter((t) => t >= ahora - UNA_HORA_MS);
    return this.momentos.filter((t) => t >= desde).length;
  }

  /** Lo más reciente primero. */
  lista(limite: number = 50): ErrorVisto[] {
    return [...this.porHuella.entries()]
      .sort((a, b) => b[1].ultimo - a[1].ultimo)
      .slice(0, limite)
      .map(([huella, e]) => ({
        huella,
        nombre: e.nombre,
        lugar: e.lugar,
        ruta: e.ruta,
        veces: e.veces,
        primero: new Date(e.primero).toISOString(),
        ultimo: new Date(e.ultimo).toISOString(),
      }));
  }

  vaciar(): void {
    this.porHuella.clear();
    this.momentos = [];
  }

  private olvidarElMasViejo(): void {
    let clave: string | null = null;
    let masViejo = Infinity;
    for (const [huella, e] of this.porHuella) {
      if (e.ultimo < masViejo) {
        masViejo = e.ultimo;
        clave = huella;
      }
    }
    if (clave !== null) this.porHuella.delete(clave);
  }
}

/** El filtro global se crea sin inyección (`new AllExceptionsFilter()`), así que comparte esta instancia. */
export const registroDeErrores = new RegistroDeErrores();
