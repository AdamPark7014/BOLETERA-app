// Solo servidor. Los créditos completos de las fotos de muestra salen de su manifiesto, que vive fuera del repo como
// los demás datos sembrados: `TIENDA_CREDITOS` = carpeta con `fotos.json` y `recintos/recintos.json`.

import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type CreditoObra = {
  clave: string;
  /** La producción o el recinto de muestra que usa la foto. */
  nombre: string;
  titulo: string;
  url: string;
  autor: string;
  autorUrl: string | null;
  licencia: string;
  licenciaUrl: string;
  cambios: string;
};

const texto = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const web = (x: unknown) => (/^https?:\/\//i.test(texto(x)) ? texto(x) : null);

/** Un renglón por obra con lo que pide su licencia; una entrada sin autor, licencia o enlaces no se inventa: se omite. */
export function obrasDe(entradas: unknown): CreditoObra[] {
  if (!entradas || typeof entradas !== 'object') return [];
  return Object.entries(entradas as Record<string, unknown>).flatMap(([clave, v]) => {
    if (!v || typeof v !== 'object') return [];
    const o = v as Record<string, unknown>;
    const url = web(o.url);
    const licenciaUrl = web(o.licenciaUrl);
    const autor = texto(o.autor);
    const licencia = texto(o.licencia);
    if (!url || !licenciaUrl || !autor || !licencia) return [];
    return [
      {
        clave: texto(o.slug) || clave,
        nombre: texto(o.nombre) || clave,
        titulo: texto(o.titulo) || 'Foto original',
        url,
        autor,
        autorUrl: web(o.autorUrl),
        licencia,
        licenciaUrl,
        cambios: texto(o.cambios) || 'recortada',
      },
    ];
  });
}

const porNombre = (a: CreditoObra, b: CreditoObra) => a.nombre.localeCompare(b.nombre, 'es');

/** `null` si no hay manifiesto (o no se puede leer): la página se queda con los créditos que manda el API. */
export async function leerCreditos(
  carpeta: string | undefined
): Promise<{ eventos: CreditoObra[]; recintos: CreditoObra[] } | null> {
  if (!carpeta?.trim()) return null;
  const leer = async (archivo: string, campo: string) => {
    try {
      const ruta = path.join(/* turbopackIgnore: true */ carpeta.trim(), archivo);
      const json = JSON.parse(await readFile(ruta, 'utf8')) as Record<string, unknown>;
      return obrasDe(json[campo]).sort(porNombre);
    } catch (e) {
      console.error(`[creditos] ${archivo}: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  };
  const [eventos, recintos] = await Promise.all([
    leer('fotos.json', 'producciones'),
    leer('recintos/recintos.json', 'recintos'),
  ]);
  return eventos.length || recintos.length ? { eventos, recintos } : null;
}
