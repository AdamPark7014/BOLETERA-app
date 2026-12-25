import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  archivosDe,
  creditoDe,
  focoDe,
  posicionDe,
  srcJpg,
  srcsetDe,
  tonoDe,
  traeTextoImpreso,
  type ArchivosArte,
  type ArteEvento,
  pantallaDe,
} from './arte.ts';

const archivo = (width: number, focal?: { x: number; y: number }): ArchivosArte => ({
  name: 'web',
  width,
  height: Math.round((width * 9) / 16),
  focal,
  jpg: '/media/art/e1/web.jpg',
  webp: '/media/art/e1/web.webp',
  avif: '/media/art/e1/web.avif',
  widths: [640, 960, 1280, width],
});

const arte = (extra: Partial<ArteEvento> = {}): ArteEvento => ({
  version: 1,
  id: 'a1',
  eventHue: 212,
  variants: {
    web: { ratio: '16:9', mode: 'recorte', clean: archivo(1920, { x: 0.62, y: 0.3 }) },
    phone: { ratio: '9:19.5', mode: 'recorte', clean: archivo(1080) },
  },
  ...extra,
});

test('archivosDe: la variante pedida, o null sin arte', () => {
  assert.equal(archivosDe(null, 'web'), null);
  assert.equal(archivosDe(arte(), 'poster'), null);
  assert.equal(archivosDe(arte(), 'web')?.width, 1920);
});

test('srcsetDe: anchos menores con ?w= y el grande sin parámetro', () => {
  const s = srcsetDe(archivo(1920), 'webp');
  assert.equal(
    s,
    '/media/art/e1/web.webp?w=640 640w, /media/art/e1/web.webp?w=960 960w, /media/art/e1/web.webp?w=1280 1280w, /media/art/e1/web.webp 1920w'
  );
});

test('srcJpg: el menor ancho que cubre; si no hay, el grande', () => {
  assert.equal(srcJpg(archivo(1920), 900), '/media/art/e1/web.jpg?w=960');
  assert.equal(srcJpg(archivo(1920), 3000), '/media/art/e1/web.jpg');
});

test('focoDe: el de la imagen, luego el del evento, luego un centro algo alto', () => {
  assert.deepEqual(focoDe(archivo(1920, { x: 0.62, y: 0.3 })), { x: 0.62, y: 0.3 });
  assert.deepEqual(focoDe(archivo(1080), arte({ focal: { x: 0.2, y: 0.9 } })), { x: 0.2, y: 0.9 });
  assert.deepEqual(focoDe(null), { x: 0.5, y: 0.4 });
  assert.equal(posicionDe({ x: 0.62, y: 0.3 }), '62% 30%');
});

test('tonoDe: cálidos apagados, fríos a todo color, dorado de la marca por omisión', () => {
  assert.deepEqual(tonoDe(null), { h: 38, k: 0.42 });
  assert.deepEqual(tonoDe(arte({ eventHue: 212 })), { h: 212, k: 1 });
  assert.deepEqual(tonoDe(arte({ eventHue: 350 })), { h: 350, k: 0.5 });
  assert.deepEqual(tonoDe(arte({ eventHue: 120 })), { h: 120, k: 0.8 });
  assert.equal(tonoDe(arte({ eventHue: -10 })).h, 350);
});

test('creditoDe: texto y enlace solo si es http(s)', () => {
  assert.deepEqual(creditoDe(null), { texto: '', url: null });
  assert.deepEqual(
    creditoDe(
      arte({
        source: { credit: 'Naty Tôrres · CC BY 2.0', pageUrl: 'https://commons.wikimedia.org/x' },
      })
    ),
    { texto: 'Naty Tôrres · CC BY 2.0', url: 'https://commons.wikimedia.org/x' }
  );
  assert.equal(
    creditoDe(arte({ source: { credit: 'Foto', pageUrl: 'javascript:alert(1)' } })).url,
    null
  );
  assert.equal(creditoDe(arte({ credit: 'Corto' })).texto, 'Corto');
});

test('traeTextoImpreso', () => {
  assert.equal(traeTextoImpreso(arte({ analysis: { hasText: true } })), true);
  assert.equal(traeTextoImpreso(arte()), false);
});

test('pantalla del escenario 3D: arte apaisado, luego banner o póster sueltos; nada sin imagen', () => {
  assert.equal(pantallaDe(null, null, null), null);
  assert.deepEqual(pantallaDe(null, '/media/b.jpg', '/media/p.jpg'), {
    url: '/media/b.jpg',
    foco: [0.5, 0.4],
  });
  assert.deepEqual(pantallaDe(null, null, '/media/p.jpg')?.url, '/media/p.jpg');
  const conArte = arte({
    focal: { x: 0.3, y: 0.2 },
    variants: { banner: { ratio: '21:9', mode: 'recorte', clean: archivo(2400) } },
  });
  const p = pantallaDe(conArte, '/media/b.jpg', null);
  assert.ok(p && p.url !== '/media/b.jpg', 'usa el arte, no el banner suelto');
  assert.deepEqual(p?.foco, [0.3, 0.2]);
});

test('el crédito no repite «Foto:» cuando ya llega escrito', () => {
  assert.equal(
    creditoDe({ version: 1, id: 'x', eventHue: 0, variants: {}, credit: 'Foto: Ana · CC BY 2.0' })
      .texto,
    'Ana · CC BY 2.0'
  );
});
