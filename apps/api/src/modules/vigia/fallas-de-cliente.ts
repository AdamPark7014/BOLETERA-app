import { RegistroDeErrores } from './registro-de-errores';

/**
 * Fallas que avisan las pantallas (tienda, panel, taquilla) y las apps.
 *
 * Llegan por una puerta pública, así que aquí no se confía en nada de lo recibido: cada campo se
 * recorta a una forma conocida y lo que no cabe en ella se descarta. No se acepta ni se guarda el
 * mensaje del error, la URL con sus valores, la sesión ni la dirección de quien avisa.
 * Llevan su propia cuenta, aparte de los errores del servidor: un navegador viejo o una extensión
 * hacen ruido que no debe disparar la alarma del servidor.
 */

export const ORIGENES = ['tienda', 'panel', 'taquilla', 'app-android', 'app-ios'] as const;
export type Origen = (typeof ORIGENES)[number];

const TIPOS = ['error', 'promesa', 'pantalla', 'gpu', 'cierre'] as const;
type Tipo = (typeof TIPOS)[number];

export type FallaLimpia = {
  origen: Origen;
  tipo: Tipo;
  nombre: string;
  lugar: string;
  ruta: string;
  version: string | null;
};

function texto(valor: unknown, max: number): string {
  return typeof valor === 'string' ? valor.slice(0, max) : '';
}

/** `TypeError`, `ChunkLoadError`, `java.lang.IllegalStateException`… Otra cosa queda en `Error`. */
function nombreLimpio(valor: unknown): string {
  const s = texto(valor, 80);
  return /^[A-Za-z_$][\w$.]{0,79}$/.test(s) ? s : 'Error';
}

/** Solo el nombre del archivo, con letras, números y los signos de un nombre de archivo. */
function archivoLimpio(valor: unknown): string {
  const sinParametros = texto(valor, 400).split(/[?#]/)[0] ?? '';
  const nombre = sinParametros.split(/[\\/]/).pop() ?? '';
  return /^[\w.\-~[\]()+$]{1,80}$/.test(nombre) ? nombre : 'sin archivo';
}

/**
 * La ruta como patrón: sin parámetros, y cada tramo que no sea una palabra simple (un id, un folio,
 * el nombre largo de un evento con su clave) se cambia por `:id`. Así no se guarda a qué evento,
 * orden o persona correspondía la pantalla.
 */
export function rutaComoPatron(valor: unknown): string {
  const camino = (texto(valor, 300).split(/[?#]/)[0] ?? '').trim();
  if (!camino.startsWith('/')) return 'ruta desconocida';
  const tramos = camino
    .split('/')
    .filter((t) => t !== '')
    .slice(0, 6)
    .map((t) => (/^[a-z][a-z-]{0,23}$/.test(t) ? t : ':id'));
  return `/${tramos.join('/')}`;
}

/** Devuelve la falla ya limpia, o `null` si no viene de un origen conocido. */
export function limpiarFalla(cuerpo: unknown): FallaLimpia | null {
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) return null;
  const c = cuerpo as Record<string, unknown>;
  const origen = ORIGENES.find((o) => o === c.origen);
  if (!origen) return null;

  const tipo = TIPOS.find((t) => t === c.tipo) ?? 'error';
  const linea = Number(c.linea);
  const conLinea = Number.isInteger(linea) && linea > 0 && linea < 1_000_000 ? `:${linea}` : '';
  const version = texto(c.version, 24);

  return {
    origen,
    tipo,
    nombre: nombreLimpio(c.nombre),
    lugar: `${archivoLimpio(c.archivo)}${conLinea}`,
    ruta: rutaComoPatron(c.ruta),
    version: /^[\w.\-+]{1,24}$/.test(version) ? version : null,
  };
}

/** Anota la falla en el registro de pantallas. Devuelve `false` si se descartó. */
export function anotarFalla(
  registro: RegistroDeErrores,
  cuerpo: unknown,
  ahora: number = Date.now()
): boolean {
  const falla = limpiarFalla(cuerpo);
  if (!falla) return false;
  registro.anotarDatos(
    {
      nombre: falla.tipo === 'error' ? falla.nombre : `${falla.nombre} (${falla.tipo})`,
      lugar: falla.version ? `${falla.lugar} · v${falla.version}` : falla.lugar,
      ruta: `${falla.origen} ${falla.ruta}`,
    },
    ahora
  );
  return true;
}

/** Cuenta de las fallas de pantallas y apps, aparte de la del servidor. Vive en el proceso. */
export const registroDeFallasDeCliente = new RegistroDeErrores();
