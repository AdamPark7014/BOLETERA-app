/**
 * Copia a `/media` la imagen que el promotor puso con un enlace de fuera: la tienda y las apps dejan de depender de un
 * servidor ajeno (que puede caerse, cambiar la foto o ver a los compradores).
 *
 * El host lo escribe una persona, así que aquí no hay lista cerrada. Lo que protege: solo https por el 443 y sin IP
 * escrita; la dirección se revisa al CONECTAR (el nombre no puede resolver distinto entre la revisión y la descarga),
 * también en cada redirección; tope de tiempo y tamaño; y lo que se guarda no es el archivo de origen, sino la imagen
 * vuelta a codificar.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { lookup as dnsLookup } from 'node:dns';
import { request } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ART_URL_PREFIX, artDir, artUrl } from './art-store';
import { normalizeSource, type SourceImage } from './image-io';
import {
  UnsafeUrlError,
  isPrivateAddress,
  safeGetImage,
  type SafeFetchOptions,
} from './safe-fetch';

/** Ningún arte generado empieza así: su carpeta lleva los últimos 14 caracteres del id del evento. */
const SET_PREFIX = 'externa-';
const EXTERNAL_URL_PREFIX = `${ART_URL_PREFIX}/${SET_PREFIX}`;
/** Un nombre con punto: deja fuera `localhost` y los nombres internos de la red del servidor. */
const ANY_PUBLIC_HOST = [/^[a-z0-9-]+(\.[a-z0-9-]+)+$/];

export function isExternalImage(image: string | null | undefined): boolean {
  return !!image && /^https?:\/\//i.test(image.trim());
}

/** Copia de una imagen que puso el promotor: vive en `/media/art`, pero no es arte nuestro y no se pisa sola. */
export function isPromoterCopy(image: string | null | undefined): boolean {
  return !!image?.startsWith(EXTERNAL_URL_PREFIX);
}

/** Resuelve y revisa en el mismo paso: el socket se abre a la dirección revisada, no a otra. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))
      return callback(new UnsafeUrlError('El host resuelve a una dirección privada'), '', 0);
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
};

/** `fetch` mínimo (GET, sin seguir redirecciones) que conecta con `publicLookup`. */
const pinnedFetch: typeof fetch = (input, init) =>
  new Promise((resolve, reject) => {
    const url = new URL(String(input));
    // Con una IP escrita Node no llama a `lookup`.
    if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
      reject(new UnsafeUrlError('Sin direcciones IP'));
      return;
    }
    const req = request(
      url,
      {
        headers: init?.headers as Record<string, string>,
        signal: init?.signal ?? undefined,
        lookup: publicLookup,
        agent: false,
      },
      (res) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers))
          if (value !== undefined) headers.set(name, String(value));
        const status = res.statusCode ?? 502;
        const empty = status === 204 || status === 304 || (status >= 300 && status < 400);
        if (empty) res.resume();
        resolve(
          new Response(empty ? null : (Readable.toWeb(res) as unknown as ReadableStream), {
            status,
            headers,
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });

/** Descarga, limpia y guarda. Devuelve la ruta pública; el mismo contenido siempre da la misma. */
export async function copyExternalImage(
  rawUrl: string,
  options: SafeFetchOptions & { dir?: string } = {}
): Promise<string> {
  const { dir = artDir(), ...fetchOptions } = options;
  const { buffer } = await safeGetImage(rawUrl.trim(), {
    hosts: ANY_PUBLIC_HOST,
    fetchImpl: pinnedFetch,
    ...fetchOptions,
  });
  return saveCopy(await normalizeSource(buffer), { dir });
}

/** Un logo puede medir menos que una foto y se sirve chico. */
const LOGO_MIN_SIDE = 96;
const LOGO_MAX_SIDE = 1024;

/**
 * Guarda la foto que alguien subió desde su teléfono (la de un artista, el logo o una del sitio). Mismo trato que una copia de fuera: se vuelve a
 * codificar, sin metadatos ni GPS, y nadie la pisa sola. Un logo con transparencia la conserva (WebP).
 */
export async function saveUploadedImage(
  buffer: Buffer,
  use: 'artista' | 'logo' | 'sitio',
  dir = artDir()
): Promise<string> {
  const logo = use === 'logo';
  const source = await normalizeSource(buffer, logo ? { minSide: LOGO_MIN_SIDE } : {});
  return saveCopy(source, {
    dir,
    side: logo ? LOGO_MAX_SIDE : undefined,
    transparent: logo && source.hasAlpha,
  });
}

async function saveCopy(
  source: SourceImage,
  options: { dir: string; side?: number; transparent?: boolean }
): Promise<string> {
  const { dir, side = 2560, transparent = false } = options;
  const sharp = (await import('sharp')).default;
  const sized = sharp(source.buffer).resize({
    width: side,
    height: side,
    fit: 'inside',
    withoutEnlargement: true,
  });
  const ext = transparent ? 'webp' : 'jpg';
  const out = transparent
    ? await sized.webp({ quality: 92, alphaQuality: 100 }).toBuffer()
    : // Una imagen de fuera con transparencia se queda sobre blanco: así se veía en la página de donde viene.
      await sized
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
  const setId = `${SET_PREFIX}${createHash('sha256').update(out).digest('hex').slice(0, 12)}`;
  const file = join(dir, setId, `web-clean.${ext}`);
  if (!existsSync(file)) {
    await mkdir(join(dir, setId), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      await writeFile(tmp, out);
      await rename(tmp, file);
    } finally {
      await rm(tmp, { force: true });
    }
  }
  return artUrl(setId, 'web-clean', ext);
}
