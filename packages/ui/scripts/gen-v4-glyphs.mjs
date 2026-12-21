// Genera src/components/v4/glyphs.generated.ts a partir de Phosphor 2.1.1 (MIT) y del catálogo de módulos del
// sistema v4 (apps-2026-12-20\sistema-v4\iconos\iconos.json). Uso:
//   node packages/ui/scripts/gen-v4-glyphs.mjs <carpeta-phosphor> <iconos.json>
// La carpeta de Phosphor tiene archivos «<nombre>__<peso>.svg» (rejilla 256).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [phosphorDir, catalogPath] = process.argv.slice(2);
if (!phosphorDir || !catalogPath) {
  console.error('Uso: node gen-v4-glyphs.mjs <carpeta-phosphor> <iconos.json>');
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'src', 'components', 'v4', 'glyphs.generated.ts');

const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));

// Glifos de interfaz (peso regular) además de los de módulo (peso fill).
const UI = [
  'magnifying-glass',
  'bell',
  'lightning',
  'caret-down',
  'caret-right',
  'caret-left',
  'arrow-right',
  'arrow-up-right',
  'arrow-left',
  'calendar-blank',
  'map-pin',
  'users',
  'check',
  'x',
  'plus',
  'minus',
  'funnel',
  'dots-three',
  'download-simple',
  'export',
  'pencil-simple',
  'eye',
  'sun',
  'moon',
  'gear',
  'sliders-horizontal',
  'trend-up',
  'trend-down',
  'armchair',
  'ticket',
  'qr-code',
  'clock',
  'warning',
  'info',
  'house',
  'storefront',
  'receipt',
  'user',
  'lock-simple',
  'arrow-u-up-left',
  'check-circle',
  'cloud-slash',
  'wifi-slash',
  'list-bullets',
  'arrows-clockwise',
  'door-open',
  'cash-register',
];
const FILL_EXTRA = [
  'house',
  'receipt',
  'calendar-star',
  'map-trifold',
  'bank',
  'seal-percent',
  'identification-badge',
];

function read(name, weight) {
  const svg = readFileSync(join(phosphorDir, `${name}__${weight}.svg`), 'utf8');
  const paths = [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1]);
  if (paths.length === 0) throw new Error(`Sin trazo: ${name} ${weight}`);
  return paths.join(' ');
}

const modules = catalog.map((item) => {
  const name = item.glifo.split('/')[1];
  const ink = String(item.color).includes('glifo');
  const hex = String(item.color).split(' ')[0];
  return { id: item.id, name: item.nombre, glyph: name, color: hex, ink };
});

const fillNames = [...new Set([...modules.map((m) => m.glyph), ...FILL_EXTRA])].sort();
const fill = Object.fromEntries(
  fillNames.map((n) => [n, read(n, n === 'dots-three' ? 'bold' : 'fill')])
);
const regular = Object.fromEntries([...new Set(UI)].sort().map((n) => [n, read(n, 'regular')]));

const src = `// GENERADO por packages/ui/scripts/gen-v4-glyphs.mjs: no editar a mano.
// Phosphor Icons 2.1.1 (MIT, https://phosphoricons.com) en rejilla 256 y el catálogo de módulos del sistema v4.

export const GLYPH_FILL: Record<string, string> = ${JSON.stringify(fill, null, 1)};

export const GLYPH_REGULAR: Record<string, string> = ${JSON.stringify(regular, null, 1)};

export type ModuleDef = { id: string; name: string; glyph: string; color: string; ink: boolean };

export const MODULES: ModuleDef[] = ${JSON.stringify(modules, null, 1)};
`;
writeFileSync(out, src);
console.log(
  'escrito',
  out,
  Math.round(src.length / 1024) + ' KB',
  fillNames.length,
  'fill',
  Object.keys(regular).length,
  'regular'
);
