#!/usr/bin/env node
/**
 * Generador de tokens móviles de Black Ticket (Android + iOS).
 *
 * Lee la ÚNICA fuente de diseño móvil, `packages/ui/src/tokens/bt-mobile.tokens.json`, y escribe dos archivos
 * GENERADOS (con encabezado «no editar a mano»):
 *
 *   Android  apps/mobile-native/android/app/src/main/java/<paquete>/ui/BtTokens.kt
 *   iOS      apps/mobile-native/ios/BlackTicket/UI/Comun/BtTokens.swift
 *
 * La carpeta y el paquete se descubren buscando el tema actual (`Temas.kt` / `Temas.swift`), no están
 * escritos a mano aquí. Sin dependencias: solo Node.
 *
 * Antes de escribir comprueba el sistema, y si algo no cumple NO escribe nada:
 *   - los dos temas (Noche y Marfil) tienen exactamente las mismas llaves;
 *   - cada par de texto/fondo de `contrastes` llega a su razón mínima (WCAG);
 *   - los veredictos de Puerta respetan la regla de luminancia (claro pasa, oscuro no pasa);
 *   - las familias y pesos de letra existen en las fuentes empaquetadas;
 *   - los matices de los perfiles apuntan a un módulo que existe.
 *
 * Uso:
 *   node scripts/tokens/gen-mobile-tokens.mjs            escribe los archivos generados
 *   node scripts/tokens/gen-mobile-tokens.mjs --check    NO escribe: sale con 1 si lo generado no coincide (CI)
 *   pnpm tokens:movil  /  pnpm tokens:movil:check
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUTA_FUENTE = 'packages/ui/src/tokens/bt-mobile.tokens.json';
const SOLO_COMPROBAR = process.argv.includes('--check');

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

const fallar = (mensaje) => {
  console.error(`\n✗ tokens móviles: ${mensaje}`);
  process.exit(1);
};

const HEX6 = /^#[0-9A-Fa-f]{6}$/;

/** Número sin ceros de más: 2 → "2", 0.5500 → "0.55". */
const num = (n) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4))));

const mayuscula1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const minuscula1 = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/** Color de la fuente → { r, g, b, a } (0–255, alfa 0–1). Acepta '#RRGGBB' o { hex, alfa }. */
function leerColor(valor, ruta) {
  if (typeof valor === 'string') {
    if (!HEX6.test(valor)) fallar(`${ruta}: «${valor}» no es #RRGGBB`);
    return { ...partirHex(valor), a: 1 };
  }
  if (valor && typeof valor === 'object' && typeof valor.hex === 'string') {
    if (!HEX6.test(valor.hex)) fallar(`${ruta}: «${valor.hex}» no es #RRGGBB`);
    const a = valor.alfa;
    if (typeof a !== 'number' || a < 0 || a > 1)
      fallar(`${ruta}: alfa debe ser un número de 0 a 1`);
    return { ...partirHex(valor.hex), a };
  }
  return fallar(`${ruta}: no es un color ('#RRGGBB' o { hex, alfa })`);
}

function partirHex(h) {
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16),
  };
}

/** Degradado vertical: [{ color, pos }] con pos ascendente de 0 a 1. */
function leerDegradado(valor, ruta) {
  const paradas = valor?.degradado;
  if (!Array.isArray(paradas) || paradas.length < 2)
    fallar(`${ruta}: un degradado necesita 2 paradas o más`);
  let anterior = -1;
  return paradas.map((p, i) => {
    if (typeof p.pos !== 'number' || p.pos < 0 || p.pos > 1 || p.pos < anterior) {
      fallar(`${ruta}[${i}]: «pos» debe estar entre 0 y 1 y no bajar`);
    }
    anterior = p.pos;
    return { color: leerColor(p.color, `${ruta}[${i}].color`), pos: p.pos };
  });
}

const esDegradado = (v) => v && typeof v === 'object' && Array.isArray(v.degradado);

/** Luminancia relativa (WCAG 2.x) de un color opaco. */
function luminancia({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Razón de contraste (WCAG) entre dos colores opacos. */
function contraste(a, b) {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const f2 = (n) => n.toFixed(2);

// ─────────────────────────────────────────────────────────────────────────────
// Lectura y validación de la fuente
// ─────────────────────────────────────────────────────────────────────────────

const textoFuente = readFileSync(join(raiz, RUTA_FUENTE), 'utf8');
let T;
try {
  T = JSON.parse(textoFuente);
} catch (e) {
  fallar(`${RUTA_FUENTE} no es JSON válido: ${e.message}`);
}
const huella = createHash('sha256')
  .update(textoFuente.replace(/\r\n/g, '\n'))
  .digest('hex')
  .slice(0, 12);

const notasUsables = (obj) => Object.keys(obj).filter((k) => !k.startsWith('_'));

function validarTemas() {
  const temas = T.temas;
  const nombres = notasUsables(temas);
  if (nombres.join() !== 'noche,marfil')
    fallar('«temas» debe tener exactamente noche y marfil, en ese orden');
  const llaves = notasUsables(temas.noche);
  const otras = notasUsables(temas.marfil);
  const sobran = otras.filter((k) => !llaves.includes(k));
  const faltan = llaves.filter((k) => !otras.includes(k));
  if (sobran.length || faltan.length) {
    fallar(
      `Noche y Marfil no tienen las mismas llaves (faltan en Marfil: ${faltan.join(', ') || '—'}; sobran: ${sobran.join(', ') || '—'})`
    );
  }
  const tipos = {};
  for (const llave of llaves) {
    const dn = esDegradado(temas.noche[llave]);
    const dm = esDegradado(temas.marfil[llave]);
    if (dn !== dm) fallar(`temas.${llave}: es degradado en un tema y color en el otro`);
    tipos[llave] = dn ? 'degradado' : 'color';
    for (const tema of nombres) {
      if (dn) leerDegradado(temas[tema][llave], `temas.${tema}.${llave}`);
      else leerColor(temas[tema][llave], `temas.${tema}.${llave}`);
    }
  }
  return { llaves, tipos };
}

/** Colores sólidos de un valor de tema: el color, o cada parada de un degradado. */
function coloresDe(valor, ruta) {
  return esDegradado(valor)
    ? leerDegradado(valor, ruta).map((p) => p.color)
    : [leerColor(valor, ruta)];
}

function validarContrastes() {
  const resultados = [];
  for (const par of T.contrastes.pares) {
    const temas = par.tema === '*' ? ['noche', 'marfil'] : [par.tema];
    for (const tema of temas) {
      const textos = coloresDe(T.temas[tema][par.texto], `temas.${tema}.${par.texto}`);
      const fondos = coloresDe(T.temas[tema][par.fondo], `temas.${tema}.${par.fondo}`);
      if (textos.length !== 1) fallar(`contrastes: «${par.texto}» debe ser un color sólido`);
      let peor = Infinity;
      for (const fondo of fondos) peor = Math.min(peor, contraste(textos[0], fondo));
      resultados.push({ tema, ...par, razon: peor });
      if (peor < par.min) {
        fallar(
          `contraste insuficiente en ${tema}: ${par.texto} sobre ${par.fondo} = ${f2(peor)}:1 (mínimo ${par.min}:1)`
        );
      }
    }
  }
  return resultados;
}

function validarVeredicto() {
  const v = T.veredicto;
  const info = {};
  const hechos = notasUsables(v).filter((k) => typeof v[k] === 'object' && !Array.isArray(v[k]));
  for (const nombre of hechos) {
    const fondo = leerColor(v[nombre].fondo, `veredicto.${nombre}.fondo`);
    const letra = leerColor(v[nombre].letra, `veredicto.${nombre}.letra`);
    const razon = contraste(letra, fondo);
    if (razon < 4.5)
      fallar(`veredicto.${nombre}: letra sobre fondo = ${f2(razon)}:1 (mínimo 4.5:1)`);
    info[nombre] = { lum: luminancia(fondo), razon };
  }
  for (const nombre of v.claros) {
    if (!info[nombre]) fallar(`veredicto.claros: «${nombre}» no existe`);
    if (info[nombre].lum < 0.3)
      fallar(
        `veredicto.${nombre} debe ser CLARO (luminancia ≥ 0.30, tiene ${f2(info[nombre].lum)})`
      );
  }
  for (const nombre of v.oscuros) {
    if (!info[nombre]) fallar(`veredicto.oscuros: «${nombre}» no existe`);
    if (info[nombre].lum > 0.15)
      fallar(
        `veredicto.${nombre} debe ser OSCURO (luminancia ≤ 0.15, tiene ${f2(info[nombre].lum)})`
      );
  }
  return info;
}

const FAMILIAS = {
  condensada: [600, 700, 800],
  texto: [400, 500, 600, 700],
};

function validarLetra() {
  const roles = T.letra.roles;
  for (const [nombre, r] of Object.entries(roles)) {
    if (!FAMILIAS[r.familia])
      fallar(`letra.${nombre}: familia «${r.familia}» no existe (condensada | texto)`);
    if (!FAMILIAS[r.familia].includes(r.peso)) {
      fallar(
        `letra.${nombre}: la familia ${r.familia} solo trae los pesos ${FAMILIAS[r.familia].join(', ')} (pidió ${r.peso})`
      );
    }
    const fijo = typeof r.tamano === 'number';
    const auto = typeof r.tamanoMin === 'number' && typeof r.tamanoMax === 'number';
    if (!fijo && !auto) fallar(`letra.${nombre}: falta «tamano» (o «tamanoMin» y «tamanoMax»)`);
    if (fijo && typeof r.interlinea !== 'number') fallar(`letra.${nombre}: falta «interlinea»`);
    if (!fijo && typeof r.interlineaRazon !== 'number')
      fallar(`letra.${nombre}: falta «interlineaRazon»`);
    if (typeof r.tracking !== 'number') fallar(`letra.${nombre}: falta «tracking»`);
    if (fijo && r.tamano < 12) fallar(`letra.${nombre}: ningún texto va menor de 12`);
  }
  for (const nombre of T.letra.quiosco.roles) {
    if (!roles[nombre]) fallar(`letra.quiosco.roles: «${nombre}» no existe`);
  }
}

function validarRestante() {
  const mod = notasUsables(T.modulos).filter((k) => Array.isArray(T.modulos[k]));
  for (const k of mod) {
    if (T.modulos[k].length !== 2) fallar(`modulos.${k}: debe ser [noche, marfil]`);
    T.modulos[k].forEach((c, i) => leerColor(c, `modulos.${k}[${i}]`));
  }
  for (const [perfil, matiz] of Object.entries(T.perfiles)) {
    if (perfil.startsWith('_')) continue;
    if (!mod.includes(matiz)) fallar(`perfiles.${perfil}: el matiz «${matiz}» no está en modulos`);
  }
  for (const [k, v] of Object.entries(T.mapa.rampa)) leerColor(v, `mapa.rampa.${k}`);
  T.mapa.zonas.forEach((v, i) => leerColor(v, `mapa.zonas.${i}`));
  leerDegradado(T.mapa.escenario, 'mapa.escenario');
  for (const [k, v] of Object.entries(T.pase)) if (!k.startsWith('_')) leerColor(v, `pase.${k}`);
}

const { llaves: LLAVES_TEMA, tipos: TIPOS_TEMA } = validarTemas();
const CONTRASTES = validarContrastes();
const VEREDICTO_INFO = validarVeredicto();
validarLetra();
validarRestante();

// ─────────────────────────────────────────────────────────────────────────────
// Descubrimiento de carpeta y paquete
// ─────────────────────────────────────────────────────────────────────────────

const OMITIR = new Set(['build', '.gradle', '.kotlin', 'node_modules', '.git', 'DerivedData']);

/** Primer archivo con ese nombre, el más cercano a la raíz. */
function buscar(dirRaiz, nombreArchivo) {
  const cola = [dirRaiz];
  while (cola.length) {
    const dir = cola.shift();
    if (!existsSync(dir)) continue;
    const entradas = readdirSync(dir, { withFileTypes: true });
    for (const e of entradas) if (e.isFile() && e.name === nombreArchivo) return join(dir, e.name);
    for (const e of entradas)
      if (e.isDirectory() && !OMITIR.has(e.name)) cola.push(join(dir, e.name));
  }
  return null;
}

function destinos() {
  const temaKt = buscar(join(raiz, 'apps/mobile-native/android/app/src/main/java'), 'Temas.kt');
  if (!temaKt)
    fallar('no encontré Temas.kt en apps/mobile-native/android (¿cambió la carpeta del tema?)');
  const paquete = /^package\s+([\w.]+)/m.exec(readFileSync(temaKt, 'utf8'))?.[1];
  if (!paquete) fallar(`${relative(raiz, temaKt)} no declara «package»`);
  const temaSwift = buscar(join(raiz, 'apps/mobile-native/ios/BlackTicket'), 'Temas.swift');
  if (!temaSwift) fallar('no encontré Temas.swift en apps/mobile-native/ios/BlackTicket');
  return {
    paquete,
    kotlin: join(dirname(temaKt), 'BtTokens.kt'),
    swift: join(dirname(temaSwift), 'BtTokens.swift'),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Android · Kotlin (Jetpack Compose)
// ─────────────────────────────────────────────────────────────────────────────

const ktColor = (c) => {
  const aa = Math.round(c.a * 255)
    .toString(16)
    .padStart(2, '0');
  const hex = [c.r, c.g, c.b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `Color(0x${(aa + hex).toUpperCase()})`;
};

const ktBrush = (paradas) =>
  `Brush.verticalGradient(${paradas.map((p) => `${num(p.pos)}f to ${ktColor(p.color)}`).join(', ')})`;

const ktValor = (valor, ruta) =>
  esDegradado(valor) ? ktBrush(leerDegradado(valor, ruta)) : ktColor(leerColor(valor, ruta));

const ktFamilia = { condensada: 'Fuentes.Titulos', texto: 'Fuentes.Texto' };
const ktPeso = {
  400: 'FontWeight.Normal',
  500: 'FontWeight.Medium',
  600: 'FontWeight.SemiBold',
  700: 'FontWeight.Bold',
  800: 'FontWeight.ExtraBold',
};

/** Comentario KDoc de una nota, partido a ~100 columnas. */
function ktDoc(nota, sangria = '') {
  if (!nota) return [];
  const palabras = nota.replace(/\*\//g, '* /').split(/\s+/);
  const lineas = [];
  let actual = '';
  for (const p of palabras) {
    if ((actual + ' ' + p).trim().length > 96) {
      lineas.push(actual);
      actual = p;
    } else actual = (actual + ' ' + p).trim();
  }
  if (actual) lineas.push(actual);
  return [`${sangria}/**`, ...lineas.map((l) => `${sangria} * ${l}`), `${sangria} */`];
}

function generarKotlin(paquete) {
  const L = [];
  const push = (...ls) => L.push(...ls);

  push(
    '// =============================================================================',
    '//  GENERADO · NO EDITAR A MANO',
    `//  Fuente    : ${RUTA_FUENTE} (v${T.version}, sha256 ${huella})`,
    '//  Generador : scripts/tokens/gen-mobile-tokens.mjs',
    '//  Cambiar   : edita la fuente y corre `pnpm tokens:movil`.',
    '//  Candado   : `pnpm tokens:movil:check` falla si este archivo no coincide con la fuente.',
    '// =============================================================================',
    `package ${paquete}`,
    '',
    'import androidx.compose.animation.core.CubicBezierEasing',
    'import androidx.compose.animation.core.Easing',
    'import androidx.compose.animation.core.SpringSpec',
    'import androidx.compose.animation.core.spring',
    'import androidx.compose.runtime.Immutable',
    'import androidx.compose.ui.graphics.Brush',
    'import androidx.compose.ui.graphics.Color',
    'import androidx.compose.ui.text.TextStyle',
    'import androidx.compose.ui.text.font.FontWeight',
    'import androidx.compose.ui.unit.TextUnit',
    'import androidx.compose.ui.unit.dp',
    'import androidx.compose.ui.unit.em',
    'import androidx.compose.ui.unit.sp',
    '',
    '/** Versión de la fuente de tokens de la que salió este archivo. */',
    `const val BT_TOKENS_VERSION = "${T.version}"`,
    ''
  );

  // Temas
  push(...ktDoc(T.temas._nota));
  push('@Immutable', 'class BtColores(', '    val oscuro: Boolean,');
  for (const k of LLAVES_TEMA)
    push(`    val ${k}: ${TIPOS_TEMA[k] === 'degradado' ? 'Brush' : 'Color'},`);
  push(')', '');
  push('object BtTemas {');
  for (const tema of ['noche', 'marfil']) {
    push(`    val ${mayuscula1(tema)} = BtColores(`, `        oscuro = ${tema === 'noche'},`);
    for (const k of LLAVES_TEMA)
      push(`        ${k} = ${ktValor(T.temas[tema][k], `temas.${tema}.${k}`)},`);
    push('    )', '');
  }
  push(
    '    /** El tema según el modo oscuro del sistema o la preferencia del usuario (Noche es el de omisión). */'
  );
  push('    fun de(oscuro: Boolean): BtColores = if (oscuro) Noche else Marfil', '}', '');

  // Veredicto
  push(...ktDoc(T.veredicto._nota));
  push('@Immutable', 'class BtVeredictoColor(val fondo: Color, val letra: Color)', '');
  push('object BtVeredicto {');
  for (const nombre of notasUsables(T.veredicto).filter((k) => VEREDICTO_INFO[k])) {
    const v = T.veredicto[nombre];
    const i = VEREDICTO_INFO[nombre];
    if (i) push(`    /** Luminancia ${f2(i.lum)} · letra ${f2(i.razon)}:1. */`);
    push(
      `    val ${mayuscula1(nombre)} = BtVeredictoColor(${ktColor(leerColor(v.fondo))}, ${ktColor(leerColor(v.letra))})`
    );
  }
  push('}', '');

  // Mapa
  push(...ktDoc(T.mapa._nota));
  push('object BtMapa {');
  const rampa = Object.keys(T.mapa.rampa);
  for (const k of rampa) push(`    val ${mayuscula1(k)} = ${ktColor(leerColor(T.mapa.rampa[k]))}`);
  push(`    val Rampa: List<Color> = listOf(${rampa.map(mayuscula1).join(', ')})`);
  push(
    '    /** Un tono por zona, de la más cara a la más barata: el plano del recinto (`SOBRIOS` de la web). */'
  );
  push('    val Zonas: List<Color> = listOf(');
  for (const z of T.mapa.zonas) push(`        ${ktColor(leerColor(z))},`);
  push('    )');
  push(`    val PrecioSobreOscuro = ${ktColor(leerColor(T.mapa.precioSobreOscuro))}`);
  push(`    val PrecioSobreClaro = ${ktColor(leerColor(T.mapa.precioSobreClaro))}`);
  push(`    val ZonaElegida = ${ktColor(leerColor(T.mapa.zonaElegida))}`);
  push(`    val AroElegida = ${ktColor(leerColor(T.mapa.aroElegida))}`);
  push(`    val AroAncho = ${num(T.mapa.aroAncho)}.dp`);
  push(`    const val ElegidaEscala = ${num(T.mapa.elegidaEscala)}f`);
  push(`    const val ZonaReposoAlfa = ${num(T.mapa.zonaReposoAlfa)}f`);
  push(`    val Escenario = ${ktBrush(leerDegradado(T.mapa.escenario, 'mapa.escenario'))}`);
  push(`    val EscenarioTexto = ${ktColor(leerColor(T.mapa.escenarioTexto))}`);
  push(`    val PistaArriba = ${ktColor(leerColor(T.mapa.pistaArriba))}`);
  push(`    val PistaAbajo = ${ktColor(leerColor(T.mapa.pistaAbajo))}`);
  push('}', '');

  // Módulos y perfiles
  const modulos = notasUsables(T.modulos).filter((k) => Array.isArray(T.modulos[k]));
  push(...ktDoc(T.modulos._nota));
  push(
    '@Immutable',
    'class BtMatiz(val noche: Color, val marfil: Color) {',
    '    fun de(oscuro: Boolean): Color = if (oscuro) noche else marfil',
    '}',
    ''
  );
  push(
    'object BtModulos {',
    `    /** Opacidad del fondo del mosaico. */`,
    `    const val Lavado = ${num(T.modulos.lavado)}f`
  );
  for (const k of modulos) {
    const [n, m] = T.modulos[k];
    push(`    val ${mayuscula1(k)} = BtMatiz(${ktColor(leerColor(n))}, ${ktColor(leerColor(m))})`);
  }
  push('}', '');
  push(...ktDoc(T.perfiles._nota));
  push('object BtPerfiles {');
  for (const [perfil, matiz] of Object.entries(T.perfiles)) {
    if (!perfil.startsWith('_'))
      push(`    val ${mayuscula1(perfil)}: BtMatiz = BtModulos.${mayuscula1(matiz)}`);
  }
  push('}', '');

  // Pase
  push(...ktDoc(T.pase._nota));
  push('object BtPase {');
  for (const [k, v] of Object.entries(T.pase))
    if (!k.startsWith('_')) push(`    val ${mayuscula1(k)} = ${ktColor(leerColor(v))}`);
  push('}', '');

  // Letra
  push(...ktDoc(T.letra._nota));
  push(
    '@Immutable',
    'class BtRolLetra(',
    '    val nombre: String,',
    '    val estilo: TextStyle,',
    '    val mayusculas: Boolean,',
    '    /** Solo el veredicto: la letra crece de `estilo.fontSize` a este tamaño según el ancho disponible. */',
    '    val tamanoMax: TextUnit = TextUnit.Unspecified,',
    ')',
    ''
  );
  push('object BtLetra {');
  for (const [nombre, r] of Object.entries(T.letra.roles)) {
    const auto = typeof r.tamanoMin === 'number';
    const tamano = auto ? r.tamanoMin : r.tamano;
    const partes = [
      `fontFamily = ${ktFamilia[r.familia]}`,
      `fontWeight = ${ktPeso[r.peso]}`,
      `fontSize = ${num(tamano)}.sp`,
      auto ? `lineHeight = ${num(r.interlineaRazon)}.em` : `lineHeight = ${num(r.interlinea)}.sp`,
    ];
    if (r.tracking !== 0) partes.push(`letterSpacing = (${num(r.tracking)}).em`);
    if (r.tabular) partes.push('fontFeatureSettings = "tnum"');
    push(`    val ${mayuscula1(nombre)} = BtRolLetra(`);
    push(`        nombre = "${nombre}",`);
    push('        estilo = TextStyle(');
    for (const p of partes) push(`            ${p},`);
    push('        ),');
    push(`        mayusculas = ${r.mayusculas},`);
    if (auto) push(`        tamanoMax = ${num(r.tamanoMax)}.sp,`);
    push('    )', '');
  }
  const q = T.letra.quiosco;
  push(...ktDoc(q._nota, '    '));
  push(`    const val QuioscoDelta = ${num(q.delta)}`);
  push(`    const val QuioscoMinimo = ${num(q.minimo)}`);
  push(`    const val QuioscoCambioExito = ${num(q.cambioExito)}`);
  push(`    val QuioscoRoles: Set<String> = setOf(${q.roles.map((r) => `"${r}"`).join(', ')})`);
  push('', ...ktDoc(T.letra.escalaSistema._nota, '    '));
  push(
    `    val EscalasDeSistema: List<Float> = listOf(${T.letra.escalaSistema.pruebas.map((n) => `${num(n)}f`).join(', ')})`
  );
  push('}', '');

  // Espacio, radio, tamaño
  push(...ktDoc(T.espacio._nota));
  push('object BtEspacio {');
  for (const [k, v] of Object.entries(T.espacio.escala))
    push(`    val ${mayuscula1(k)} = ${num(v)}.dp`);
  for (const k of ['margen', 'margenForma', 'seccion', 'grupo', 'elemento', 'enLinea'])
    push(`    val ${mayuscula1(k)} = ${num(T.espacio[k])}.dp`);
  push('}', '');

  push(...ktDoc(T.radio._nota));
  push('object BtRadio {');
  for (const k of notasUsables(T.radio)) push(`    val ${mayuscula1(k)} = ${num(T.radio[k])}.dp`);
  push('}', '');

  push(...ktDoc(T.tamano._nota));
  push('object BtTamano {');
  for (const k of notasUsables(T.tamano)) {
    if (k === 'icono') {
      for (const [n, v] of Object.entries(T.tamano.icono))
        push(`    val Icono${mayuscula1(n)} = ${num(v)}.dp`);
    } else push(`    val ${mayuscula1(k)} = ${num(T.tamano[k])}.dp`);
  }
  push('}', '');

  // Movimiento
  const mv = T.movimiento;
  const curva = (c) => `CubicBezierEasing(${c.map((n) => `${num(n)}f`).join(', ')})`;
  push(...ktDoc(mv._nota));
  push('object BtMov {', '    /** Duraciones en milisegundos. */');
  for (const [k, v] of Object.entries(mv.duracion))
    push(`    const val ${mayuscula1(k)} = ${num(v)}`);
  push('');
  for (const [k, v] of Object.entries(mv.curva))
    push(`    val Curva${mayuscula1(k)}: Easing = ${curva(v)}`);
  push('');
  push(`    const val PresionEscala = ${num(mv.presionEscala)}f`);
  push(`    const val ResorteAmortiguamiento = ${num(mv.resorte.android.dampingRatio)}f`);
  push(`    const val ResorteRigidez = ${num(mv.resorte.android.stiffness)}f`);
  push('', '    /** El resorte de hojas, pulgares de segmentado y selección. */');
  push(
    '    fun <T> resorteUi(): SpringSpec<T> = spring(dampingRatio = ResorteAmortiguamiento, stiffness = ResorteRigidez)'
  );
  push('}', '');

  return L.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// iOS · Swift (SwiftUI)
// ─────────────────────────────────────────────────────────────────────────────

const swColor = (c) => {
  const hex = [c.r, c.g, c.b]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return c.a === 1 ? `Color(hex: 0x${hex})` : `Color(hex: 0x${hex}, opacidad: ${num(c.a)})`;
};

const swGradiente = (paradas) =>
  `LinearGradient(stops: [${paradas
    .map((p) => `Gradient.Stop(color: ${swColor(p.color)}, location: ${num(p.pos)})`)
    .join(', ')}], startPoint: .top, endPoint: .bottom)`;

const swValor = (valor, ruta) =>
  esDegradado(valor) ? swGradiente(leerDegradado(valor, ruta)) : swColor(leerColor(valor, ruta));

const swFuente = {
  'condensada-600': 'ArchivoCondensed-SemiBold',
  'condensada-700': 'ArchivoCondensed-Bold',
  'condensada-800': 'ArchivoCondensed-ExtraBold',
  'texto-400': 'Archivo-Regular',
  'texto-500': 'Archivo-Medium',
  'texto-600': 'Archivo-SemiBold',
  'texto-700': 'Archivo-Bold',
};

function swDoc(nota, sangria = '') {
  if (!nota) return [];
  const palabras = nota.split(/\s+/);
  const lineas = [];
  let actual = '';
  for (const p of palabras) {
    if ((actual + ' ' + p).trim().length > 100) {
      lineas.push(actual);
      actual = p;
    } else actual = (actual + ' ' + p).trim();
  }
  if (actual) lineas.push(actual);
  return lineas.map((l) => `${sangria}/// ${l}`);
}

function generarSwift() {
  const L = [];
  const push = (...ls) => L.push(...ls);

  push(
    '// =============================================================================',
    '//  GENERADO · NO EDITAR A MANO',
    `//  Fuente    : ${RUTA_FUENTE} (v${T.version}, sha256 ${huella})`,
    '//  Generador : scripts/tokens/gen-mobile-tokens.mjs',
    '//  Cambiar   : edita la fuente y corre `pnpm tokens:movil`.',
    '//  Candado   : `pnpm tokens:movil:check` falla si este archivo no coincide con la fuente.',
    '//  Usa `Color(hex:opacidad:)` de Temas.swift.',
    '// =============================================================================',
    'import SwiftUI',
    '',
    '/// Versión de la fuente de tokens de la que salió este archivo.',
    `let btTokensVersion = "${T.version}"`,
    ''
  );

  // Temas
  push(...swDoc(T.temas._nota));
  push('struct BtColores {', '    let oscuro: Bool');
  for (const k of LLAVES_TEMA)
    push(`    let ${k}: ${TIPOS_TEMA[k] === 'degradado' ? 'LinearGradient' : 'Color'}`);
  push('}', '');
  push('enum BtTemas {');
  for (const tema of ['noche', 'marfil']) {
    push(`    static let ${tema}: BtColores = BtColores(`, `        oscuro: ${tema === 'noche'},`);
    LLAVES_TEMA.forEach((k, i) => {
      const coma = i === LLAVES_TEMA.length - 1 ? '' : ',';
      push(`        ${k}: ${swValor(T.temas[tema][k], `temas.${tema}.${k}`)}${coma}`);
    });
    push('    )', '');
  }
  push(
    '    /// El tema según el modo oscuro del sistema o la preferencia del usuario (Noche es el de omisión).'
  );
  push('    static func de(oscuro: Bool) -> BtColores { oscuro ? noche : marfil }', '}', '');

  // Los mismos colores como 0xRRGGBB, para lo que trabaja con números y no con `Color` (`PielHex`, la rampa del mapa).
  // Solo entran los colores opacos en los dos temas; de un degradado entran la primera y la última parada.
  const hexNum = (c) =>
    `0x${[c.r, c.g, c.b]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()}`;
  const camposHex = [];
  for (const k of LLAVES_TEMA) {
    if (TIPOS_TEMA[k] === 'degradado') {
      camposHex.push({
        nombre: `${k}Inicio`,
        valor: (tema) => leerDegradado(T.temas[tema][k], k)[0].color,
      });
      camposHex.push({
        nombre: `${k}Fin`,
        valor: (tema) => {
          const p = leerDegradado(T.temas[tema][k], k);
          return p[p.length - 1].color;
        },
      });
    } else if (['noche', 'marfil'].every((t) => leerColor(T.temas[t][k], k).a === 1)) {
      camposHex.push({ nombre: k, valor: (tema) => leerColor(T.temas[tema][k], k) });
    }
  }
  push(
    '/// Los colores opacos de los dos temas como `0xRRGGBB` (sin transparencia), para lo que trabaja con números y no con',
    '/// `Color`: las pieles (`PielHex`) y la rampa del mapa. De un degradado entran su primera (`…Inicio`) y última (`…Fin`) parada.',
    'struct BtHexTema {'
  );
  for (const c of camposHex) push(`    let ${c.nombre}: UInt32`);
  push('}', '');
  push('enum BtHex {');
  for (const tema of ['noche', 'marfil']) {
    push(`    static let ${tema} = BtHexTema(`);
    camposHex.forEach((c, i) => {
      const coma = i === camposHex.length - 1 ? '' : ',';
      push(`        ${c.nombre}: ${hexNum(c.valor(tema))}${coma}`);
    });
    push('    )', '');
  }
  push(
    '    /// La rampa dorada del mapa (de la zona más barata a la más cara) como números: la misma de `BtMapa.rampa`.',
    `    static let mapaRampa: [UInt32] = [${Object.keys(T.mapa.rampa)
      .map((k) => hexNum(leerColor(T.mapa.rampa[k])))
      .join(', ')}]`,
    '}',
    ''
  );

  // Veredicto
  push(...swDoc(T.veredicto._nota));
  push('struct BtVeredictoColor {', '    let fondo: Color', '    let letra: Color', '}', '');
  push('enum BtVeredicto {');
  for (const nombre of notasUsables(T.veredicto).filter((k) => VEREDICTO_INFO[k])) {
    const v = T.veredicto[nombre];
    const i = VEREDICTO_INFO[nombre];
    push(`    /// Luminancia ${f2(i.lum)} · letra ${f2(i.razon)}:1.`);
    push(
      `    static let ${nombre} = BtVeredictoColor(fondo: ${swColor(leerColor(v.fondo))}, letra: ${swColor(leerColor(v.letra))})`
    );
  }
  push('}', '');

  // Mapa
  push(...swDoc(T.mapa._nota));
  push('enum BtMapa {');
  const rampa = Object.keys(T.mapa.rampa);
  for (const k of rampa) push(`    static let ${k} = ${swColor(leerColor(T.mapa.rampa[k]))}`);
  push(`    static let rampa: [Color] = [${rampa.join(', ')}]`);
  push(
    '    /// Un tono por zona, de la más cara a la más barata: el plano del recinto (`SOBRIOS` de la web).'
  );
  push('    static let zonas: [Color] = [');
  for (const z of T.mapa.zonas) push(`        ${swColor(leerColor(z))},`);
  push('    ]');
  push(`    static let precioSobreOscuro = ${swColor(leerColor(T.mapa.precioSobreOscuro))}`);
  push(`    static let precioSobreClaro = ${swColor(leerColor(T.mapa.precioSobreClaro))}`);
  push(`    static let zonaElegida = ${swColor(leerColor(T.mapa.zonaElegida))}`);
  push(`    static let aroElegida = ${swColor(leerColor(T.mapa.aroElegida))}`);
  push(`    static let aroAncho: CGFloat = ${num(T.mapa.aroAncho)}`);
  push(`    static let elegidaEscala: CGFloat = ${num(T.mapa.elegidaEscala)}`);
  push(`    static let zonaReposoAlfa: Double = ${num(T.mapa.zonaReposoAlfa)}`);
  push(
    `    static let escenario: LinearGradient = ${swGradiente(leerDegradado(T.mapa.escenario, 'mapa.escenario'))}`
  );
  push(`    static let escenarioTexto = ${swColor(leerColor(T.mapa.escenarioTexto))}`);
  push(`    static let pistaArriba = ${swColor(leerColor(T.mapa.pistaArriba))}`);
  push(`    static let pistaAbajo = ${swColor(leerColor(T.mapa.pistaAbajo))}`);
  push('}', '');

  // Módulos y perfiles
  const modulos = notasUsables(T.modulos).filter((k) => Array.isArray(T.modulos[k]));
  push(...swDoc(T.modulos._nota));
  push(
    'struct BtMatiz {',
    '    let noche: Color',
    '    let marfil: Color',
    '    func de(oscuro: Bool) -> Color { oscuro ? noche : marfil }',
    '}',
    ''
  );
  push(
    'enum BtModulos {',
    '    /// Opacidad del fondo del mosaico.',
    `    static let lavado: Double = ${num(T.modulos.lavado)}`
  );
  for (const k of modulos) {
    const [n, m] = T.modulos[k];
    push(
      `    static let ${k} = BtMatiz(noche: ${swColor(leerColor(n))}, marfil: ${swColor(leerColor(m))})`
    );
  }
  push('}', '');
  push(...swDoc(T.perfiles._nota));
  push('enum BtPerfiles {');
  for (const [perfil, matiz] of Object.entries(T.perfiles)) {
    if (!perfil.startsWith('_')) push(`    static let ${perfil}: BtMatiz = BtModulos.${matiz}`);
  }
  push('}', '');

  // Pase
  push(...swDoc(T.pase._nota));
  push('enum BtPase {');
  for (const [k, v] of Object.entries(T.pase))
    if (!k.startsWith('_')) push(`    static let ${k} = ${swColor(leerColor(v))}`);
  push('}', '');

  // Letra
  push(...swDoc(T.letra._nota));
  push(
    'struct BtRolLetra {',
    '    let nombre: String',
    '    /// Nombre PostScript de la fuente (ver `UIAppFonts` en Info.plist).',
    '    let fuente: String',
    '    let tamano: CGFloat',
    '    /// Solo el veredicto: la letra crece de `tamano` a este tamaño según el ancho disponible.',
    '    let tamanoMax: CGFloat?',
    '    let interlinea: CGFloat',
    '    /// Espaciado entre letras en puntos (la fuente lo da en em).',
    '    let tracking: CGFloat',
    '    let mayusculas: Bool',
    '    let tabular: Bool',
    '    /// Estilo de Dynamic Type con el que crece; `nil` = tamaño fijo (el veredicto de Puerta).',
    '    let estiloDinamico: Font.TextStyle?',
    '',
    '    /// Fuente lista para usar. Las cifras salen con dígitos del mismo ancho.',
    '    var font: Font {',
    '        let base: Font',
    '        if let estilo = estiloDinamico {',
    '            base = Font.custom(fuente, size: tamano, relativeTo: estilo)',
    '        } else {',
    '            base = Font.custom(fuente, fixedSize: tamano)',
    '        }',
    '        return tabular ? base.monospacedDigit() : base',
    '    }',
    '}',
    ''
  );
  push('enum BtLetra {');
  for (const [nombre, r] of Object.entries(T.letra.roles)) {
    const auto = typeof r.tamanoMin === 'number';
    const tamano = auto ? r.tamanoMin : r.tamano;
    const interlinea = auto ? Number((tamano * r.interlineaRazon).toFixed(2)) : r.interlinea;
    const tracking = Number((r.tracking * tamano).toFixed(3));
    push(`    static let ${nombre} = BtRolLetra(`);
    push(`        nombre: "${nombre}",`);
    push(`        fuente: "${swFuente[`${r.familia}-${r.peso}`]}",`);
    push(`        tamano: ${num(tamano)},`);
    push(`        tamanoMax: ${auto ? num(r.tamanoMax) : 'nil'},`);
    push(`        interlinea: ${num(interlinea)},`);
    push(`        tracking: ${num(tracking)},`);
    push(`        mayusculas: ${r.mayusculas},`);
    push(`        tabular: ${r.tabular},`);
    push(`        estiloDinamico: ${r.iosEstilo ? `.${r.iosEstilo}` : 'nil'}`);
    push('    )', '');
  }
  const q = T.letra.quiosco;
  push(...swDoc(q._nota, '    '));
  push(`    static let quioscoDelta: CGFloat = ${num(q.delta)}`);
  push(`    static let quioscoMinimo: CGFloat = ${num(q.minimo)}`);
  push(`    static let quioscoCambioExito: CGFloat = ${num(q.cambioExito)}`);
  push(`    static let quioscoRoles: Set<String> = [${q.roles.map((r) => `"${r}"`).join(', ')}]`);
  push('', ...swDoc(T.letra.escalaSistema._nota, '    '));
  push(
    `    static let escalasDeSistema: [Double] = [${T.letra.escalaSistema.pruebas.map(num).join(', ')}]`
  );
  push('}', '');

  // Espacio, radio, tamaño
  push(...swDoc(T.espacio._nota));
  push('enum BtEspacio {');
  for (const [k, v] of Object.entries(T.espacio.escala))
    push(`    static let ${k}: CGFloat = ${num(v)}`);
  for (const k of ['margen', 'margenForma', 'seccion', 'grupo', 'elemento', 'enLinea'])
    push(`    static let ${k}: CGFloat = ${num(T.espacio[k])}`);
  push('}', '');

  push(...swDoc(T.radio._nota));
  push('enum BtRadio {');
  for (const k of notasUsables(T.radio)) push(`    static let ${k}: CGFloat = ${num(T.radio[k])}`);
  push('}', '');

  push(...swDoc(T.tamano._nota));
  push('enum BtTamano {');
  for (const k of notasUsables(T.tamano)) {
    if (k === 'icono') {
      for (const [n, v] of Object.entries(T.tamano.icono))
        push(`    static let icono${mayuscula1(n)}: CGFloat = ${num(v)}`);
    } else push(`    static let ${k}: CGFloat = ${num(T.tamano[k])}`);
  }
  push('}', '');

  // Movimiento
  const mv = T.movimiento;
  push(...swDoc(mv._nota));
  push('enum BtMov {', '    /// Duraciones en SEGUNDOS (la fuente las da en milisegundos).');
  for (const [k, v] of Object.entries(mv.duracion))
    push(`    static let ${k}: Double = ${num(v / 1000)}`);
  push('');
  for (const [k, c] of Object.entries(mv.curva)) {
    push(
      `    static func ${k}(_ duracion: Double) -> Animation {`,
      `        .timingCurve(${c.map(num).join(', ')}, duration: duracion)`,
      '    }'
    );
  }
  push('');
  push(`    static let presionEscala: CGFloat = ${num(mv.presionEscala)}`);
  push('    /// El resorte de hojas, pulgares de segmentado y selección.');
  push(
    `    static let resorte: Animation = .spring(response: ${num(mv.resorte.ios.response)}, dampingFraction: ${num(mv.resorte.ios.dampingFraction)})`
  );
  push('}', '');

  return L.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// Escribir o comprobar
// ─────────────────────────────────────────────────────────────────────────────

const rutas = destinos();
const salidas = [
  { ruta: rutas.kotlin, texto: generarKotlin(rutas.paquete) },
  { ruta: rutas.swift, texto: generarSwift() },
];

const normalizar = (s) => s.replace(/\r\n/g, '\n');
let desajustes = 0;

for (const { ruta, texto } of salidas) {
  const rel = relative(raiz, ruta).replace(/\\/g, '/');
  const nuevo = texto.endsWith('\n') ? texto : `${texto}\n`;
  const actual = existsSync(ruta) ? normalizar(readFileSync(ruta, 'utf8')) : null;
  if (SOLO_COMPROBAR) {
    if (actual === null) {
      console.error(`✗ falta ${rel} (corre: pnpm tokens:movil)`);
      desajustes++;
    } else if (actual !== nuevo) {
      const a = actual.split('\n');
      const b = nuevo.split('\n');
      const i = a.findIndex((l, n) => l !== b[n]);
      console.error(
        `✗ ${rel} no coincide con la fuente (primera diferencia en la línea ${i + 1}). Corre: pnpm tokens:movil`
      );
      desajustes++;
    } else {
      console.log(`✓ ${rel}`);
    }
  } else if (actual === nuevo) {
    console.log(`= ${rel} (sin cambios)`);
  } else {
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, nuevo, 'utf8');
    console.log(`+ ${rel}`);
  }
}

if (SOLO_COMPROBAR) {
  if (desajustes) process.exit(1);
  console.log('✓ tokens móviles: lo generado coincide con la fuente');
} else {
  const peor = CONTRASTES.reduce((m, c) => (c.razon < m.razon ? c : m));
  console.log(
    `✓ tokens móviles v${T.version}: ${CONTRASTES.length} contrastes verificados (el más justo: ${peor.tema} ${peor.texto}/${peor.fondo} = ${f2(peor.razon)}:1)`
  );
}
