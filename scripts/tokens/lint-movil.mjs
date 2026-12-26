#!/usr/bin/env node
/**
 * Candado de colores sueltos en las apps nativas (Fase 0 del rediseño v2).
 *
 * Todo color sale de `BtTokens.kt` / `BtTokens.swift` (generados desde `bt-mobile.tokens.json`). Mientras se
 * migran las pantallas, este script cuenta los colores escritos a mano y los compara contra una línea base por
 * archivo (`lint-movil-baseline.json`): puede BAJAR, nunca subir. Un color suelto nuevo, o más en un archivo
 * que ya tenía, falla.
 *
 * Qué cuenta (fuera de los archivos generados, comentarios y textos no cuentan):
 *   kotlinColor  Color(0x…), Color(red = …), Color(255, …)                     en android/app/src/main
 *   kotlinHex    literales 0xAARRGGBB que NO van dentro de Color(…) (p. ej. una constante que luego se pinta)
 *   swiftColor   Color(hex:), Color(red:), Color(white:), Color(.sRGB…), UIColor(red:…)   en ios/BlackTicket
 *   swiftHex     literales 0xRRGGBB / 0xAARRGGBB que NO van dentro de Color(hex:) (p. ej. tablas de PielHex)
 *
 * También falla si iPhone nombra un ícono que no está en su catálogo (en pantalla sale un hueco).
 *
 * Uso:
 *   node scripts/tokens/lint-movil.mjs             comprueba (sale con 1 si hay colores sueltos nuevos)
 *   node scripts/tokens/lint-movil.mjs --sellar    baja la línea base a lo que hay hoy (nunca la sube)
 *   node scripts/tokens/lint-movil.mjs --autoprueba  demuestra que el lint falla con un color suelto de prueba
 *   pnpm lint:movil
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raizRepo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUTA_BASE = join(raizRepo, 'scripts/tokens/lint-movil-baseline.json');

const CARPETAS = [
  { dir: 'apps/mobile-native/android/app/src/main', ext: '.kt', lenguaje: 'kotlin' },
  { dir: 'apps/mobile-native/ios/BlackTicket', ext: '.swift', lenguaje: 'swift' },
];
const OMITIR = new Set(['build', '.gradle', '.kotlin', 'node_modules', 'DerivedData']);
const CATEGORIAS = ['kotlinColor', 'kotlinHex', 'swiftColor', 'swiftHex'];
const MARCA_GENERADO = 'GENERADO · NO EDITAR A MANO';
// Sistema v4: sus colores viven en UN solo archivo por plataforma (tokens a mano, aparte de los generados para no mover
// las pantallas en pausa). El candado sigue vigilando todo lo demás: una pantalla v4 con un color suelto falla.
const ARCHIVOS_DE_TOKENS_V4 = /(^|\/)(UI|ui)\/V4\/V4Tokens\.(swift|kt)$/;

// ─────────────────────────────────────────────────────────────────────────────
// Limpieza: quita comentarios y el contenido de los textos (conserva los saltos de línea)
// ─────────────────────────────────────────────────────────────────────────────

export function limpiar(src, lenguaje) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      let nivel = 1;
      i += 2;
      while (i < n && nivel > 0) {
        if (src[i] === '/' && src[i + 1] === '*') {
          nivel++;
          i += 2;
        } else if (src[i] === '*' && src[i + 1] === '/') {
          nivel--;
          i += 2;
        } else {
          if (src[i] === '\n') out += '\n';
          i++;
        }
      }
      continue;
    }
    if (c === '"' && src.startsWith('"""', i)) {
      i += 3;
      while (i < n && !src.startsWith('"""', i)) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 3;
      out += '""';
      continue;
    }
    if (c === '"') {
      i++;
      while (i < n && src[i] !== '"' && src[i] !== '\n') {
        if (src[i] === '\\') i++;
        i++;
      }
      i++;
      out += '""';
      continue;
    }
    // Kotlin: '"' es un carácter, no el inicio de un texto.
    if (c === "'" && lenguaje === 'kotlin') {
      const fin = src.indexOf("'", i + (src[i + 1] === '\\' ? 3 : 2));
      if (fin > 0 && fin - i <= 8) {
        out += "''";
        i = fin + 1;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Conteo
// ─────────────────────────────────────────────────────────────────────────────

const RE = {
  kotlinColor: /\bColor\(\s*(?:0x[0-9A-Fa-f_]+|red\s*=|\d+\s*,)/g,
  kotlinHexTodos: /\b0x[0-9A-Fa-f]{8}L?\b/g,
  kotlinHexEnColor: /\bColor\(\s*0x[0-9A-Fa-f]{8}L?\b/g,
  swiftColor: /\b(?:Color|UIColor)\(\s*(?:hex\s*:|red\s*:|white\s*:|\.sRGB|\.displayP3)/g,
  swiftHexTodos: /\b0x[0-9A-Fa-f]{6,8}\b/g,
  swiftHexEnColor: /\bColor\(\s*hex\s*:\s*0x[0-9A-Fa-f]{6,8}\b/g,
};

const lineaDe = (texto, indice) => texto.slice(0, indice).split('\n').length;

/** Literales hex que NO son el argumento directo de un Color(…): [líneas]. */
function hexSueltos(limpio, reTodos, reEnColor) {
  const dentro = new Set(
    [...limpio.matchAll(reEnColor)].map((m) => m.index + m[0].lastIndexOf('0x'))
  );
  return [...limpio.matchAll(reTodos)]
    .filter((m) => !dentro.has(m.index))
    .map((m) => lineaDe(limpio, m.index));
}

/** Cuenta por categoría y devuelve también las líneas donde ocurre cada una (para el aviso). */
export function contar(src, lenguaje) {
  const limpio = limpiar(src, lenguaje);
  const res = { conteos: {}, lineas: {} };
  const lineasDe = (re) => [...limpio.matchAll(re)].map((m) => lineaDe(limpio, m.index));
  if (lenguaje === 'kotlin') {
    res.lineas.kotlinColor = lineasDe(RE.kotlinColor);
    res.lineas.kotlinHex = hexSueltos(limpio, RE.kotlinHexTodos, RE.kotlinHexEnColor);
  } else {
    res.lineas.swiftColor = lineasDe(RE.swiftColor);
    res.lineas.swiftHex = hexSueltos(limpio, RE.swiftHexTodos, RE.swiftHexEnColor);
  }
  for (const [k, v] of Object.entries(res.lineas)) res.conteos[k] = v.length;
  return res;
}

function* recorrer(dir, ext) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (OMITIR.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* recorrer(p, ext);
    else if (e.name.endsWith(ext)) yield p;
  }
}

/** { 'ruta/relativa': { conteos, lineas } } de todo lo que NO es generado. */
export function medir(raiz = raizRepo) {
  const out = {};
  for (const { dir, ext, lenguaje } of CARPETAS) {
    for (const archivo of recorrer(join(raiz, dir), ext)) {
      const src = readFileSync(archivo, 'utf8');
      if (src.slice(0, 600).includes(MARCA_GENERADO)) continue;
      if (ARCHIVOS_DE_TOKENS_V4.test(relative(raiz, archivo).replace(/\\/g, '/'))) continue;
      const r = contar(src, lenguaje);
      if (Object.values(r.conteos).some((n) => n > 0))
        out[relative(raiz, archivo).replace(/\\/g, '/')] = r;
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Comparar con la línea base
// ─────────────────────────────────────────────────────────────────────────────

export function comparar(medido, base) {
  const subidas = [];
  const bajadas = [];
  const archivos = new Set([...Object.keys(medido), ...Object.keys(base.archivos ?? {})]);
  for (const archivo of [...archivos].sort()) {
    for (const cat of CATEGORIAS) {
      const hoy = medido[archivo]?.conteos[cat] ?? 0;
      const antes = base.archivos?.[archivo]?.[cat] ?? 0;
      if (hoy > antes)
        subidas.push({ archivo, cat, antes, hoy, lineas: medido[archivo].lineas[cat] });
      else if (hoy < antes) bajadas.push({ archivo, cat, antes, hoy });
    }
  }
  return { subidas, bajadas };
}

function totales(medido) {
  const t = Object.fromEntries(CATEGORIAS.map((c) => [c, 0]));
  for (const r of Object.values(medido)) for (const [c, n] of Object.entries(r.conteos)) t[c] += n;
  return t;
}

function baseDesde(medido) {
  const archivos = {};
  for (const [archivo, r] of Object.entries(medido).sort(([a], [b]) => a.localeCompare(b))) {
    const fila = Object.fromEntries(Object.entries(r.conteos).filter(([, n]) => n > 0));
    if (Object.keys(fila).length) archivos[archivo] = fila;
  }
  return {
    _nota:
      'Línea base del candado de colores sueltos (scripts/tokens/lint-movil.mjs): colores escritos a mano por archivo. SOLO puede bajar. Al migrar una pantalla a BtTokens, corre `pnpm lint:movil -- --sellar` para fijar el nuevo piso. No la edites a mano para subirla.',
    totales: totales(medido),
    archivos,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Autoprueba: el lint DEBE fallar con un color suelto
// ─────────────────────────────────────────────────────────────────────────────

function autoprueba() {
  const raiz = mkdtempSync(join(tmpdir(), 'lint-movil-'));
  try {
    const kt = join(raiz, 'apps/mobile-native/android/app/src/main/java/x');
    const sw = join(raiz, 'apps/mobile-native/ios/BlackTicket/UI');
    mkdirSync(kt, { recursive: true });
    mkdirSync(sw, { recursive: true });
    writeFileSync(
      join(kt, 'Limpia.kt'),
      'val a = BtTemas.Noche.canvas // Color(0xFF123456) en un comentario no cuenta\nval s = "Color(0xFF123456)"\n'
    );
    writeFileSync(join(kt, 'Sucia.kt'), 'val a = Color(0xFF123456)\nval b = Color(0xFFABCDEF)\n');
    writeFileSync(join(kt, 'BtTokens.kt'), `// ${MARCA_GENERADO}\nval a = Color(0xFF123456)\n`);
    writeFileSync(
      join(sw, 'Sucia.swift'),
      'let c = Color(hex: 0x123456)\nlet t = PielHex(fondo: 0xABCDEF)\n'
    );
    writeFileSync(
      join(sw, 'Limpia.swift'),
      '// Color(hex: 0x123456)\nlet c = BtTemas.noche.canvas\n'
    );
    const medido = medir(raiz);
    const claves = Object.keys(medido).sort();
    const esperado = [
      'apps/mobile-native/android/app/src/main/java/x/Sucia.kt',
      'apps/mobile-native/ios/BlackTicket/UI/Sucia.swift',
    ];
    if (claves.join() !== esperado.join())
      throw new Error(`archivos medidos inesperados: ${claves.join(', ')}`);
    if (medido[esperado[0]].conteos.kotlinColor !== 2)
      throw new Error('debía contar 2 Color(0x…) en Sucia.kt');
    if (medido[esperado[1]].conteos.swiftColor !== 1 || medido[esperado[1]].conteos.swiftHex !== 1)
      throw new Error('debía contar 1 Color(hex:) y 1 hex suelto en Sucia.swift');
    const { subidas } = comparar(medido, { archivos: { [esperado[0]]: { kotlinColor: 1 } } });
    const kt1 = subidas.find((s) => s.archivo === esperado[0] && s.cat === 'kotlinColor');
    if (!kt1 || kt1.antes !== 1 || kt1.hoy !== 2)
      throw new Error('con una línea base de 1 y 2 colores en Sucia.kt debía fallar');
    if (subidas.length !== 3)
      throw new Error(
        `debía haber 3 subidas (kotlinColor, swiftColor, swiftHex) y hubo ${subidas.length}`
      );
    const sinSubida = comparar(medido, baseDesde(medido));
    if (sinSubida.subidas.length) throw new Error('contra su propia línea base no debía fallar');
    console.log(
      '✓ autoprueba del lint móvil: un color suelto de prueba SÍ lo hace fallar; los generados, comentarios y textos no cuentan'
    );
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Principal
// ─────────────────────────────────────────────────────────────────────────────

function principal() {
  const args = process.argv.slice(2);
  if (args.includes('--autoprueba')) return autoprueba();

  const medido = medir();
  const hoy = totales(medido);
  const resumen = CATEGORIAS.map((c) => `${c} ${hoy[c]}`).join(' · ');

  if (!existsSync(RUTA_BASE)) {
    if (!args.includes('--sellar')) {
      console.error(
        '✗ lint móvil: no hay línea base (scripts/tokens/lint-movil-baseline.json). Créala con: pnpm lint:movil -- --sellar'
      );
      process.exit(1);
    }
    writeFileSync(RUTA_BASE, `${JSON.stringify(baseDesde(medido), null, 2)}\n`, 'utf8');
    console.log(`✓ lint móvil: línea base creada (${resumen})`);
    return;
  }

  const base = JSON.parse(readFileSync(RUTA_BASE, 'utf8'));
  const { subidas, bajadas } = comparar(medido, base);

  const sinIcono = iconosFaltantes();
  if (sinIcono.length) {
    console.error(
      '✗ lint móvil: iPhone nombra íconos que no existen (se ven como un hueco vacío):'
    );
    for (const f of sinIcono) console.error(`  ${f.archivo}:${f.linea}  ${f.recurso}`);
    process.exit(1);
  }

  if (args.includes('--sellar')) {
    if (subidas.length) {
      console.error(
        '✗ lint móvil: no se puede sellar, hay colores sueltos nuevos (la línea base solo baja):'
      );
      mostrarSubidas(subidas);
      process.exit(1);
    }
    writeFileSync(RUTA_BASE, `${JSON.stringify(baseDesde(medido), null, 2)}\n`, 'utf8');
    console.log(
      `✓ lint móvil: línea base fijada (${resumen}); bajó en ${bajadas.length} renglón(es)`
    );
    return;
  }

  if (subidas.length) {
    console.error(
      `✗ lint móvil: colores sueltos NUEVOS en las apps nativas (${subidas.length} renglón(es)):`
    );
    mostrarSubidas(subidas);
    console.error(
      '\nUsa un token de BtTokens (BtTemas.Noche.* / BtTemas.noche.*, BtVeredicto, BtMapa, BtModulos…).'
    );
    console.error(
      'Si falta el color, agrégalo a packages/ui/src/tokens/bt-mobile.tokens.json y corre `pnpm tokens:movil`.'
    );
    process.exit(1);
  }
  const nota = bajadas.length
    ? ` · bajó en ${bajadas.length} renglón(es): corre \`pnpm lint:movil -- --sellar\` para fijar el nuevo piso`
    : '';
  console.log(`✓ lint móvil: sin colores sueltos nuevos (${resumen})${nota}`);
}

/**
 * Íconos de iPhone que el código nombra y el catálogo no trae: Swift no avisa y en pantalla queda un hueco. (En Android un
 * `R.drawable` que no existe ya no compila.) Mismo nombre que arma `V4Glifo.recurso`.
 */
function iconosFaltantes() {
  const raizIos = join(raizRepo, 'apps/mobile-native/ios');
  const catalogo = join(raizIos, 'Resources/Assets.xcassets');
  if (!existsSync(catalogo)) return [];
  const hay = new Set(
    readdirSync(catalogo, { recursive: true })
      .map((r) => String(r).split(/[\\/]/).pop())
      .filter((r) => r.endsWith('.imageset'))
      .map((r) => r.slice(0, -'.imageset'.length))
  );
  const sufijos = { regular: '', relleno: '_fill', negrita: '_bold' };
  const recurso = (glifo, peso) =>
    `v4_${glifo.replaceAll('-', '_')}${glifo === 'magnifying-glass' ? '' : (sufijos[peso] ?? '')}`;
  const faltan = [];
  for (const r of readdirSync(join(raizIos, 'BlackTicket'), { recursive: true })) {
    if (!String(r).endsWith('.swift')) continue;
    const archivo = join(raizIos, 'BlackTicket', String(r));
    readFileSync(archivo, 'utf8')
      .split(/\r?\n/)
      .forEach((texto, i) => {
        if (texto.trimStart().startsWith('//')) return;
        const nombres = [
          ...[...texto.matchAll(/"(ph_[a-z0-9_]+)"/g)].map((m) => m[1]),
          ...[...texto.matchAll(/V4Glifo\("([a-z0-9-]+)"(?:, \.(\w+))?/g)].map((m) =>
            recurso(m[1], m[2] ?? 'regular')
          ),
          ...[...texto.matchAll(/glifo: "([a-z0-9-]+)"[^"]*?peso: \.(\w+)/g)].map((m) =>
            recurso(m[1], m[2])
          ),
        ];
        for (const n of nombres) {
          if (!hay.has(n)) {
            faltan.push({ archivo: relative(raizRepo, archivo), linea: i + 1, recurso: n });
          }
        }
      });
  }
  return faltan;
}

function mostrarSubidas(subidas) {
  for (const s of subidas) {
    console.error(
      `  ${s.archivo}  ${s.cat}: ${s.antes} → ${s.hoy}  (líneas ${s.lineas.join(', ')})`
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal();
