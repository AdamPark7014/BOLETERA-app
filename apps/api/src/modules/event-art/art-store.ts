/**
 * Dónde viven los archivos del arte y cómo se sirven: un juego por carpeta (`storage/art/<id>`), con los
 * formatos grandes en JPG y el resto (WebP, AVIF y cada ancho de `?w=`) hechos al pedirlos y guardados en
 * disco. Cada juego nuevo es otra carpeta, así que la caché puede ser eterna.
 */
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { ART_VARIANT_NAMES, ART_WIDTHS } from './art-types';

export const SET_ID_RE = /^[a-z0-9]{3,24}-[a-z0-9]{3,12}$/;
export const ART_FILE_RE =
  /^(icon|card|poster|phone|tablet|web|banner)-(clean|titled)\.(jpg|webp|avif)$/;
export const ART_URL_PREFIX = '/media/art';

export function artDir(): string {
  return resolve(process.env.ART_DIR || join(process.cwd(), 'storage', 'art'));
}

export function ownerKey(ownerId: string): string {
  return (
    ownerId
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .slice(-14) || 'x'
  );
}

export function newSetId(ownerId: string, now = Date.now()): string {
  return `${ownerKey(ownerId)}-${now.toString(36)}`;
}

export function setPath(setId: string, dir = artDir()): string {
  return join(dir, setId);
}

export function artUrl(
  setId: string,
  name: string,
  ext: 'jpg' | 'webp' | 'avif',
  w?: number
): string {
  return `${ART_URL_PREFIX}/${setId}/${name}.${ext}${w ? `?w=${w}` : ''}`;
}

export function isVariantName(name: string): boolean {
  return (ART_VARIANT_NAMES as readonly string[]).includes(name);
}

/** Se queda con los 2 juegos más nuevos del dueño; el anterior sigue sirviendo a quien tenga abierta la página. */
export async function pruneSets(ownerId: string, keep = 2, dir = artDir()): Promise<number> {
  if (!existsSync(dir)) return 0;
  const key = `${ownerKey(ownerId)}-`;
  const sets = readdirSync(dir)
    .filter((d) => d.startsWith(key) && SET_ID_RE.test(d))
    .sort((a, b) => parseInt(a.slice(key.length), 36) - parseInt(b.slice(key.length), 36));
  const old = sets.slice(0, Math.max(0, sets.length - keep));
  for (const d of old) await rm(join(dir, d), { recursive: true, force: true });
  return old.length;
}

// ---------------------------------------------------------------------------------------------------------
// Servir: ancho pedido, formato y caché en disco

class Gate {
  private active = 0;
  private waiting: Array<() => void> = [];
  constructor(private readonly max: number) {}
  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.active >= this.max)
      await new Promise<void>((resolveWait) => this.waiting.push(resolveWait));
    this.active++;
    try {
      return await job();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

const gate = new Gate(3);
const inflight = new Map<string, Promise<string>>();

export type ServedArt = { path: string; contentType: string };

const TYPES = { jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' } as const;

/** Anchos que se aceptan: la lista cerrada, sin pasar del archivo grande (que siempre se acepta como tal). */
export function widthAllowed(w: number, masterWidth: number): boolean {
  return Number.isInteger(w) && w <= masterWidth && (ART_WIDTHS as readonly number[]).includes(w);
}

/**
 * Ruta del archivo a servir, haciéndolo si hace falta. Devuelve null si el juego o el formato no existen o si
 * el ancho pedido no está en la lista.
 */
export async function resolveArtFile(
  setId: string,
  file: string,
  width: number | undefined,
  dir = artDir()
): Promise<ServedArt | null> {
  if (!SET_ID_RE.test(setId)) return null;
  const m = ART_FILE_RE.exec(file);
  if (!m) return null;
  const [, variant, kind, ext] = m;
  const base = `${variant}-${kind}`;
  const master = join(dir, setId, `${base}.jpg`);
  if (!existsSync(master)) {
    // Un logo subido con transparencia solo existe en WebP, a un tamaño.
    const logo = join(dir, setId, `${base}.webp`);
    return ext === 'webp' && !width && existsSync(logo)
      ? { path: logo, contentType: TYPES.webp }
      : null;
  }
  const type = TYPES[ext as keyof typeof TYPES];
  if (ext === 'jpg' && !width) return { path: master, contentType: type };

  const sharp = (await import('sharp')).default;
  const meta = await sharp(master).metadata();
  const masterWidth = meta.width ?? 0;
  if (width !== undefined && !widthAllowed(width, masterWidth)) return null;
  const target = width && width < masterWidth ? width : masterWidth;
  if (ext === 'jpg' && target === masterWidth) return { path: master, contentType: type };

  const out = join(dir, setId, '_w', `${base}-${target}.${ext}`);
  if (existsSync(out)) return { path: out, contentType: type };
  const key = out;
  let job = inflight.get(key);
  if (!job) {
    job = gate
      .run(async () => {
        await mkdir(dirname(out), { recursive: true });
        const image = sharp(master).resize({ width: target, withoutEnlargement: true });
        const buf =
          ext === 'webp'
            ? await image.webp({ quality: 80, effort: 4 }).toBuffer()
            : ext === 'avif'
              ? await image.avif({ quality: 55, effort: 2 }).toBuffer()
              : await image.jpeg({ quality: 84, mozjpeg: true }).toBuffer();
        const tmp = `${out}.${process.pid}.tmp`;
        await writeFile(tmp, buf);
        await rename(tmp, out);
        return out;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  await job;
  return { path: out, contentType: type };
}

export async function readMasterSize(path: string): Promise<{ width: number; height: number }> {
  const sharp = (await import('sharp')).default;
  const m = await sharp(path).metadata();
  return { width: m.width ?? 0, height: m.height ?? 0 };
}

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

export async function readSource(setId: string, dir = artDir()): Promise<Buffer | null> {
  const p = join(dir, setId, 'source.jpg');
  return existsSync(p) ? readFile(p) : null;
}
