import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ajusteHeroe, archivosDe, focoDe, srcJpg, srcsetDe, tonoDe } from './arte.ts';
import type { ArchivosArte, ArteLite } from './tipos.ts';

const archivo = (width: number, focal?: { x: number; y: number }): ArchivosArte => ({
  name: 'web',
  width,
  height: Math.round((width * 9) / 16),
  focal,
  jpg: '/media/art/e1/web.jpg',
  webp: '/media/art/e1/web.webp',
  avif: '/media/art/e1/web.avif',
  widths: [480, 960, 1920],
});

const arte = (extra: Partial<ArteLite> = {}): ArteLite => ({
  version: 1,
  id: 'e1',
  eventHue: 212,
  variants: { web: { ratio: '16:9', mode: 'recorte', clean: archivo(2560, { x: 0.7, y: 0.3 }) } },
  ...extra,
});

test('srcset: los anchos menores con ?w= y el archivo grande sin parámetro', () => {
  const s = srcsetDe(archivo(2560), 'avif');
  assert.equal(
    s,
    '/media/art/e1/web.avif?w=480 480w, /media/art/e1/web.avif?w=960 960w, /media/art/e1/web.avif?w=1920 1920w, /media/art/e1/web.avif 2560w'
  );
});

test('srcJpg elige el ancho menor que alcance; si ninguno, el grande', () => {
  assert.equal(srcJpg(archivo(2560), 800), '/media/art/e1/web.jpg?w=960');
  assert.equal(srcJpg(archivo(2560), 5000), '/media/art/e1/web.jpg');
});

test('el foco es el de ESA imagen; sin él, el del evento; sin ninguno, arriba al centro', () => {
  const a = arte();
  assert.deepEqual(focoDe(a.variants.web!.clean, a), { x: 0.7, y: 0.3 });
  assert.deepEqual(focoDe(archivo(100), arte({ focal: { x: 0.2, y: 0.9 } })), { x: 0.2, y: 0.9 });
  assert.deepEqual(focoDe(null, null), { x: 0.5, y: 0.4 });
  assert.deepEqual(focoDe(archivo(100, { x: 3, y: -1 }), null), { x: 1, y: 0 });
});

test('archivosDe devuelve null si el arte no trae esa variante', () => {
  assert.equal(archivosDe(arte(), 'phone'), null);
  assert.equal(archivosDe(null, 'web'), null);
  assert.equal(archivosDe(arte(), 'web')?.width, 2560);
});

test('tono: el matiz del evento y menos saturación en los cálidos; sin arte, el dorado de la marca', () => {
  assert.deepEqual(tonoDe(arte()), { h: 212, k: 1 });
  assert.equal(tonoDe(arte({ eventHue: 24 })).k, 0.42);
  assert.equal(tonoDe(arte({ eventHue: 352 })).k, 0.5);
  assert.deepEqual(tonoDe(null), { h: 38, k: 0.42 });
  assert.equal(tonoDe(arte({ eventHue: 400 })).h, 40);
});

test('ajuste del héroe: la cara a la derecha y arriba no se mueve; a la izquierda o abajo se corre', () => {
  assert.deepEqual(ajusteHeroe({ x: 0.8, y: 0.3 }, { x: 0.5, y: 0.3 }), { dx: 0, dy: 0, dyp: 0 });
  const a = ajusteHeroe({ x: 0.1, y: 0.7 }, { x: 0.5, y: 0.6 });
  assert.ok(a.dx > 0, 'la cara a la izquierda se corre a la derecha');
  assert.ok(a.dy < 0, 'la cara baja se sube');
  assert.ok(a.dyp < 0, 'en el teléfono se sube el arte');
  const tope = ajusteHeroe({ x: 0, y: 1 }, { x: 0, y: 1 });
  assert.ok(tope.dx <= 30 && tope.dy >= -34 && tope.dyp >= -30, 'los corrimientos tienen tope');
});
