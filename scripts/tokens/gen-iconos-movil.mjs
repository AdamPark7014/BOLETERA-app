#!/usr/bin/env node
/**
 * Íconos de las apps nativas: Phosphor (MIT) → Android (vector drawables) e iOS (asset catalog).
 *
 * La lista de íconos es `apps/mobile-native/iconos.json` (solo los que las apps usan hoy más los de la maqueta
 * de SISTEMA-V2). De ahí salen:
 *
 *   Android  apps/mobile-native/android/app/src/main/res/drawable/ph_<nombre>.xml  (+ ph_<nombre>_fill.xml)
 *   iOS      apps/mobile-native/ios/Resources/Assets.xcassets/Phosphor/ph_<nombre>.imageset  (SVG vectorial, plantilla)
 *   Tabla    apps/mobile-native/ICONOS.md  (equivalencias Phosphor ↔ Material ↔ SF Symbols)
 *
 * Uso:
 *   node scripts/tokens/gen-iconos-movil.mjs --fuente <carpeta del paquete Phosphor>   convierte y escribe
 *   node scripts/tokens/gen-iconos-movil.mjs --check                                   NO escribe ni necesita Phosphor:
 *                                                                                      sale con 1 si falta algo, sobra algo
 *                                                                                      o un archivo está mal formado (CI)
 *
 * Cómo conseguir la fuente (fuera del repo, sin instalarla como dependencia):
 *   mkdir C:\dev\temporal\phosphor\descarga ; cd C:\dev\temporal\phosphor\descarga ; npm pack @phosphor-icons/core
 *   tar -xzf phosphor-icons-core-<versión>.tgz -C ..\extraido      →  --fuente C:\dev\temporal\phosphor\extraido\package
 *
 * Android: viewport 256 (el de Phosphor), 24 dp, relleno negro (se tiñe desde Compose con `tint`).
 * iOS: SVG de 24 pt con viewBox 256, relleno negro y «template-rendering-intent: template» (se tiñe con foregroundStyle).
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const nativo = join(raiz, 'apps/mobile-native');
const RUTA_TABLA = join(nativo, 'iconos.json');
const DIR_ANDROID = join(nativo, 'android/app/src/main/res/drawable');
const DIR_IOS = join(nativo, 'ios/Resources/Assets.xcassets/Phosphor');
const RUTA_MD = join(nativo, 'ICONOS.md');
const RUTA_LICENCIA = join(nativo, 'licencias/Phosphor-LICENSE.txt');

const args = process.argv.slice(2);
const SOLO_COMPROBAR = args.includes('--check');
const iFuente = args.indexOf('--fuente');
const CARPETA_FUENTE = iFuente >= 0 ? resolve(args[iFuente + 1] ?? '') : null;

const rel = (p) => relative(raiz, p).replace(/\\/g, '/');
const fallar = (m) => {
  console.error(`\n✗ íconos móviles: ${m}`);
  process.exit(1);
};
const normalizar = (s) => s.replace(/\r\n/g, '\n');

// ─────────────────────────────────────────────────────────────────────────────
// Tabla
// ─────────────────────────────────────────────────────────────────────────────

const tabla = JSON.parse(readFileSync(RUTA_TABLA, 'utf8'));
const iconos = tabla.iconos;
const VERSION = tabla.fuente.version;

const NOMBRE_PH = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const vistos = new Set();
for (const ic of iconos) {
  if (!NOMBRE_PH.test(ic.ph)) fallar(`nombre de Phosphor inválido: «${ic.ph}»`);
  if (vistos.has(ic.ph)) fallar(`ícono repetido en iconos.json: «${ic.ph}»`);
  vistos.add(ic.ph);
}

const base = (ph) => `ph_${ph.replace(/-/g, '_')}`;

/** Lo que debe existir: [{ ph, peso, nombre (sin extensión), svgOrigen }]. */
const variantes = iconos.flatMap((ic) => [
  { ic, peso: 'regular', nombre: base(ic.ph), origen: `assets/regular/${ic.ph}.svg` },
  ...(ic.fill
    ? [{ ic, peso: 'fill', nombre: `${base(ic.ph)}_fill`, origen: `assets/fill/${ic.ph}-fill.svg` }]
    : []),
]);

// ─────────────────────────────────────────────────────────────────────────────
// Datos de trazo: validación y lectura del SVG
// ─────────────────────────────────────────────────────────────────────────────

const PARAMETROS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Comprueba que `d` es un trazo SVG bien formado y que Android lo leerá igual (sin banderas de arco pegadas). */
function validarTrazo(d, donde) {
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  const resto = d.replace(re, '').replace(/[\s,]/g, '');
  if (resto) fallar(`${donde}: caracteres raros en el trazo («${resto.slice(0, 20)}»)`);
  let cmd = null;
  let juntos = [];
  let primero = true;
  for (const m of d.matchAll(re)) {
    if (m[1]) {
      if (juntos.length) fallar(`${donde}: comando «${cmd}» con parámetros de menos`);
      cmd = m[1];
      if (primero && cmd.toUpperCase() !== 'M') fallar(`${donde}: el trazo no empieza con M`);
      primero = false;
      continue;
    }
    if (!cmd) fallar(`${donde}: número antes de un comando`);
    const n = PARAMETROS[cmd.toUpperCase()];
    if (n === 0) fallar(`${donde}: «${cmd}» no lleva parámetros`);
    juntos.push(m[2]);
    if (
      cmd.toUpperCase() === 'A' &&
      (juntos.length === 4 || juntos.length === 5) &&
      juntos[juntos.length - 1] !== '0' &&
      juntos[juntos.length - 1] !== '1'
    ) {
      fallar(
        `${donde}: bandera de arco inválida «${juntos[juntos.length - 1]}» (¿banderas pegadas?)`
      );
    }
    if (juntos.length === n) juntos = [];
  }
  if (juntos.length) fallar(`${donde}: trazo cortado a la mitad`);
}

/** Lee un SVG de Phosphor: solo <svg> y <path d="…"/>. Cualquier otra cosa se rechaza a propósito. */
function leerSvg(texto, donde) {
  const caja = /<svg[^>]*\sviewBox="0 0 256 256"/.exec(texto);
  if (!caja) fallar(`${donde}: el viewBox no es 0 0 256 256`);
  const elementos = [...texto.matchAll(/<(\w+)/g)].map((m) => m[1]);
  const ajenos = elementos.filter((e) => e !== 'svg' && e !== 'path');
  if (ajenos.length)
    fallar(`${donde}: elementos no soportados (${[...new Set(ajenos)].join(', ')})`);
  const trazos = [...texto.matchAll(/<path\b([^>]*)\/?>/g)].map((m) => {
    const attrs = [...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)];
    const extras = attrs.filter(([, k]) => k !== 'd').map(([, k]) => k);
    if (extras.length) fallar(`${donde}: atributos no soportados en <path> (${extras.join(', ')})`);
    const d = attrs.find(([, k]) => k === 'd')?.[2];
    if (!d) fallar(`${donde}: un <path> sin «d»`);
    validarTrazo(d, donde);
    return d;
  });
  if (!trazos.length) fallar(`${donde}: sin trazos`);
  return trazos;
}

// ─────────────────────────────────────────────────────────────────────────────
// Salidas
// ─────────────────────────────────────────────────────────────────────────────

function xmlAndroid(v, trazos) {
  const espejo = v.ic.dir ? '    android:autoMirrored="true"\n' : '';
  const paths = trazos
    .map(
      (d) => `    <path\n        android:fillColor="#FF000000"\n        android:pathData="${d}" />`
    )
    .join('\n');
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<!-- Phosphor Icons ${VERSION} (MIT) · ${v.ic.ph} · ${v.peso}. GENERADO por scripts/tokens/gen-iconos-movil.mjs: no editar a mano. -->\n` +
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"\n` +
    `    android:width="24dp"\n` +
    `    android:height="24dp"\n` +
    espejo +
    `    android:viewportWidth="256"\n` +
    `    android:viewportHeight="256">\n` +
    `${paths}\n` +
    `</vector>\n`
  );
}

function svgIos(v, trazos) {
  const paths = trazos.map((d) => `<path fill="#000000" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256">${paths}</svg>\n`;
}

const jsonXcode = (obj) => `${JSON.stringify(obj, null, 2)}\n`;

const contenidoImageset = (nombre) =>
  jsonXcode({
    images: [{ filename: `${nombre}.svg`, idiom: 'universal' }],
    info: { author: 'xcode', version: 1 },
    properties: {
      'preserves-vector-representation': true,
      'template-rendering-intent': 'template',
    },
  });

const contenidoGrupo = jsonXcode({ info: { author: 'xcode', version: 1 } });

// ─────────────────────────────────────────────────────────────────────────────
// ICONOS.md (solo depende de iconos.json)
// ─────────────────────────────────────────────────────────────────────────────

function generarMd() {
  const total = iconos.length;
  const conFill = iconos.filter((i) => i.fill).length;
  const md = new Set(iconos.flatMap((i) => i.md));
  const sf = new Set(iconos.flatMap((i) => i.sf));
  const enMaqueta = iconos.filter((i) => i.mq).length;
  const lista = (xs) => (xs.length ? xs.map((x) => `\`${x}\``).join(', ') : '—');
  const filas = iconos.map((i) => {
    const a = `\`${base(i.ph)}\`${i.fill ? ` · \`${base(i.ph)}_fill\`` : ''}${i.dir ? ' ↔' : ''}`;
    return `| \`${i.ph}\` | ${a} | ${lista(i.md)} | ${lista(i.sf)} | ${i.mq ? '✓' : ''} |`;
  });
  return `${[
    '# Íconos de las apps nativas',
    '',
    '> GENERADO por `scripts/tokens/gen-iconos-movil.mjs` desde `apps/mobile-native/iconos.json`. No editar a mano:',
    '> cambia `iconos.json` y vuelve a correr el script (ver abajo).',
    '',
    `Familia única de Black Ticket v2: **Phosphor Icons ${VERSION}** (licencia MIT, copia en \`licencias/Phosphor-LICENSE.txt\`).`,
    'Mismo glifo en Android, iOS y web. Pesos: **regular** para todo y **fill** solo para el activo de la barra de pestañas y los estados',
    '(sin Material Rounded ni SF Symbols).',
    '',
    `Son **${total} íconos** (${total + conFill} archivos por plataforma, con ${conFill} gemelos rellenos): ${md.size} nombres de Material y ${sf.size} símbolos SF que las apps usan hoy, más ${enMaqueta} de la maqueta de SISTEMA-V2.`,
    '',
    '## Cómo se usan',
    '',
    '| | Android (Compose) | iOS (SwiftUI) |',
    '|---|---|---|',
    '| Archivo | `res/drawable/ph_<nombre>.xml` | `Assets.xcassets/Phosphor/ph_<nombre>.imageset` (SVG vectorial) |',
    '| Regular | `painterResource(R.drawable.ph_ticket)` | `Image("ph_ticket")` |',
    '| Relleno (activo) | `R.drawable.ph_ticket_fill` | `Image("ph_ticket_fill")` |',
    '| Color | `Icon(painter, contentDescription, tint = …)` (el dibujo es negro, se tiñe) | `.foregroundStyle(…)` (ya es plantilla) |',
    '| Tamaño | `Modifier.size(BtTamano.IconoAccion)` (16 · 20 · 24 · 48) | `.resizable().frame(width: BtTamano.iconoAccion, …)` |',
    '| Derecha a izquierda | los marcados con ↔ llevan `autoMirrored` y se espejan solos | los marcados con ↔ llevan `.flipsForRightToLeftLayoutDirection(true)` |',
    '',
    'Reglas de color (SISTEMA-V2 §3.3 y §3.4): barra de pestañas = activo `*_fill` en oro con píldora, inactivo regular en `text2`;',
    'íconos de meta (calendario, pin, reloj) en `text3`, nunca de colores; el color vive solo en los mosaicos de módulo.',
    '',
    '## Equivalencias',
    '',
    'Los nombres de Material son los de `Icons.Outlined/Filled/Rounded/AutoMirrored.*` que usa el código de Android hoy; los de SF',
    'son los de `Image(systemName:)` y `systemImage:` de iOS hoy. Un mismo ícono de Phosphor puede reemplazar varios.',
    '',
    '| Phosphor | Android / iOS (`ph_*`) | Material (Android hoy) | SF Symbols (iOS hoy) | Maqueta |',
    '|---|---|---|---|---|',
    ...filas,
    '',
    '## Regenerar o ampliar',
    '',
    '1. Agrega el renglón en `apps/mobile-native/iconos.json` (`ph` debe existir en Phosphor; `fill: true` si lleva gemelo relleno).',
    '2. Baja Phosphor fuera del repo y sin instalarlo como dependencia:',
    '   `npm pack @phosphor-icons/core` en una carpeta nueva y vacía, y extrae el `.tgz`.',
    '3. `pnpm iconos:movil -- --fuente <carpeta>\\package`',
    '4. `pnpm iconos:movil:check` comprueba (sin Phosphor) que no falta ni sobra ningún archivo y que todos están bien formados.',
  ].join('\n')}\n`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Escribir
// ─────────────────────────────────────────────────────────────────────────────

function escribirSiCambia(ruta, texto) {
  const actual = existsSync(ruta) ? normalizar(readFileSync(ruta, 'utf8')) : null;
  if (actual === texto) return false;
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, texto, 'utf8');
  return true;
}

function escribirTodo() {
  if (!CARPETA_FUENTE)
    fallar('falta --fuente <carpeta del paquete Phosphor> (ver el encabezado de este script)');
  if (!existsSync(join(CARPETA_FUENTE, 'assets/regular')))
    fallar(`${CARPETA_FUENTE} no tiene assets/regular (¿es la carpeta «package»?)`);
  const version = JSON.parse(readFileSync(join(CARPETA_FUENTE, 'package.json'), 'utf8')).version;
  if (version !== VERSION)
    fallar(
      `la fuente es Phosphor ${version} pero iconos.json dice ${VERSION}: actualiza la tabla o baja esa versión`
    );

  let cambiados = 0;
  for (const v of variantes) {
    const ruta = join(CARPETA_FUENTE, v.origen);
    if (!existsSync(ruta))
      fallar(`Phosphor no tiene ${v.origen} (¿está bien escrito «${v.ic.ph}»?)`);
    const trazos = leerSvg(readFileSync(ruta, 'utf8'), v.origen);
    cambiados += escribirSiCambia(join(DIR_ANDROID, `${v.nombre}.xml`), xmlAndroid(v, trazos))
      ? 1
      : 0;
    const dirSet = join(DIR_IOS, `${v.nombre}.imageset`);
    cambiados += escribirSiCambia(join(dirSet, `${v.nombre}.svg`), svgIos(v, trazos)) ? 1 : 0;
    cambiados += escribirSiCambia(join(dirSet, 'Contents.json'), contenidoImageset(v.nombre))
      ? 1
      : 0;
  }
  cambiados += escribirSiCambia(join(DIR_IOS, 'Contents.json'), contenidoGrupo) ? 1 : 0;

  // Lo que ya no está en la tabla se borra (solo dentro de ph_* y de la carpeta Phosphor).
  const esperados = new Set(variantes.map((v) => v.nombre));
  for (const f of readdirSync(DIR_ANDROID)) {
    if (/^ph_.*\.xml$/.test(f) && !esperados.has(f.replace(/\.xml$/, ''))) {
      rmSync(join(DIR_ANDROID, f));
      cambiados++;
    }
  }
  for (const f of readdirSync(DIR_IOS, { withFileTypes: true })) {
    if (
      f.isDirectory() &&
      f.name.endsWith('.imageset') &&
      !esperados.has(f.name.replace(/\.imageset$/, ''))
    ) {
      rmSync(join(DIR_IOS, f.name), { recursive: true });
      cambiados++;
    }
  }

  mkdirSync(dirname(RUTA_LICENCIA), { recursive: true });
  const licenciaFuente = join(CARPETA_FUENTE, 'LICENSE');
  if (!existsSync(licenciaFuente)) fallar('el paquete de Phosphor no trae LICENSE');
  if (
    normalizar(readFileSync(licenciaFuente, 'utf8')) !==
    (existsSync(RUTA_LICENCIA) ? normalizar(readFileSync(RUTA_LICENCIA, 'utf8')) : null)
  ) {
    copyFileSync(licenciaFuente, RUTA_LICENCIA);
    cambiados++;
  }
  cambiados += escribirSiCambia(RUTA_MD, generarMd()) ? 1 : 0;

  console.log(
    `✓ íconos móviles: ${iconos.length} íconos (${variantes.length} archivos por plataforma), ${cambiados} archivos escritos`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Comprobar (sin Phosphor)
// ─────────────────────────────────────────────────────────────────────────────

function comprobar() {
  const faltas = [];
  const esperados = new Set(variantes.map((v) => v.nombre));

  for (const v of variantes) {
    const xml = join(DIR_ANDROID, `${v.nombre}.xml`);
    const set = join(DIR_IOS, `${v.nombre}.imageset`);
    const svg = join(set, `${v.nombre}.svg`);
    const json = join(set, 'Contents.json');
    if (!existsSync(xml)) faltas.push(`falta ${rel(xml)}`);
    else {
      const t = normalizar(readFileSync(xml, 'utf8'));
      if (!t.includes('android:viewportWidth="256"'))
        faltas.push(`${rel(xml)}: no es un vector de Phosphor`);
      const ds = [...t.matchAll(/android:pathData="([^"]*)"/g)].map((m) => m[1]);
      if (!ds.length) faltas.push(`${rel(xml)}: sin trazos`);
      for (const d of ds) validarTrazo(d, rel(xml));
      if (Boolean(v.ic.dir) !== t.includes('android:autoMirrored="true"'))
        faltas.push(`${rel(xml)}: autoMirrored no coincide con «dir» de iconos.json`);
    }
    if (!existsSync(svg)) faltas.push(`falta ${rel(svg)}`);
    else {
      const t = normalizar(readFileSync(svg, 'utf8'));
      if (!t.includes('viewBox="0 0 256 256"')) faltas.push(`${rel(svg)}: viewBox inesperado`);
      for (const m of t.matchAll(/ d="([^"]*)"/g)) validarTrazo(m[1], rel(svg));
    }
    if (!existsSync(json)) faltas.push(`falta ${rel(json)}`);
    else if (normalizar(readFileSync(json, 'utf8')) !== contenidoImageset(v.nombre))
      faltas.push(`${rel(json)} no coincide con lo esperado`);
  }

  if (!existsSync(join(DIR_IOS, 'Contents.json')))
    faltas.push(`falta ${rel(join(DIR_IOS, 'Contents.json'))}`);
  if (existsSync(DIR_ANDROID)) {
    for (const f of readdirSync(DIR_ANDROID)) {
      if (/^ph_.*\.xml$/.test(f) && !esperados.has(f.replace(/\.xml$/, '')))
        faltas.push(`sobra ${rel(join(DIR_ANDROID, f))} (no está en iconos.json)`);
    }
  }
  if (existsSync(DIR_IOS)) {
    for (const f of readdirSync(DIR_IOS, { withFileTypes: true })) {
      if (f.isDirectory() && !esperados.has(f.name.replace(/\.imageset$/, '')))
        faltas.push(`sobra ${rel(join(DIR_IOS, f.name))} (no está en iconos.json)`);
    }
  }
  if (!existsSync(RUTA_LICENCIA))
    faltas.push(
      `falta ${rel(RUTA_LICENCIA)} (la licencia MIT de Phosphor debe viajar con los íconos)`
    );
  if (!existsSync(RUTA_MD) || normalizar(readFileSync(RUTA_MD, 'utf8')) !== generarMd())
    faltas.push(
      `${rel(RUTA_MD)} no coincide con iconos.json (corre: pnpm iconos:movil -- --fuente …)`
    );

  if (faltas.length) {
    for (const f of faltas) console.error(`✗ ${f}`);
    console.error(`\n✗ íconos móviles: ${faltas.length} problema(s)`);
    process.exit(1);
  }
  console.log(
    `✓ íconos móviles: ${iconos.length} íconos, ${variantes.length} archivos por plataforma, todo presente y bien formado`
  );
}

if (SOLO_COMPROBAR) comprobar();
else escribirTodo();
