#!/usr/bin/env node
/**
 * Colores del diseño v4 (Black Ticket · sistema v4) para Android.
 *
 * Fuente: `apps/mobile-native/android/scripts/tokens-v4.json` (copia de los valores de `sistema-v4/tokens.css` de la
 * maqueta aprobada). Salida: `ui/v4/V4Paleta.kt` (GENERADO: el candado `lint:movil` no cuenta los colores de los archivos
 * generados, y así ninguna pantalla v4 lleva un color escrito a mano).
 *
 * Es APARTE de `bt-mobile.tokens.json` a propósito: el diseño v4 solo lo usan las pantallas que Adam ya aprobó; el resto
 * de la app sigue con `BtTokens.kt` hasta que cada pantalla se apruebe.
 *
 * Uso: node apps/mobile-native/android/scripts/gen-tokens-v4.mjs [--check]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const FUENTE = join(aqui, 'tokens-v4.json');
const SALIDA = join(aqui, '../app/src/main/java/mx/boletera/mobile/ui/v4/V4Paleta.kt');
const COMPROBAR = process.argv.includes('--check');

const t = JSON.parse(readFileSync(FUENTE, 'utf8'));
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).toUpperCase().padStart(2, '0');

function color(valor) {
  const v = valor.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return `Color(0xFF${m[1].toUpperCase()})`;
  m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i.exec(v);
  if (m) return `Color(0x${hex2(Number(m[4]) * 255)}${hex2(m[1])}${hex2(m[2])}${hex2(m[3])})`;
  throw new Error(`color no válido: ${valor}`);
}

const CAMPOS = ['bg', 'bg2', 'card', 'card2', 'line', 'line2', 'scrim', 'tx', 'tx2', 'tx3', 'txInv', 'ink', 'ink2', 'onInk', 'goldText',
  'ok', 'okBg', 'warn', 'warnBg', 'bad', 'badBg', 'info', 'infoBg', 'seatOff', 'glass', 'glassLine'];

function tema(nombre, oscuro, d) {
  for (const c of CAMPOS) if (!(c in d)) throw new Error(`${nombre}: falta ${c}`);
  const args = CAMPOS.map((c) => `        ${c} = ${color(d[c])},`).join('\n');
  return `    val ${nombre} = V4Colores(\n        oscuro = ${oscuro},\n${args}\n    )`;
}

const fuente = `// =============================================================================
//  GENERADO · NO EDITAR A MANO
//  Fuente    : apps/mobile-native/android/scripts/tokens-v4.json (v${t.version})
//  Generador : apps/mobile-native/android/scripts/gen-tokens-v4.mjs
//  Cambiar   : edita la fuente y corre \`node apps/mobile-native/android/scripts/gen-tokens-v4.mjs\`.
// =============================================================================
package mx.boletera.mobile.ui.v4

import androidx.compose.ui.graphics.Color

/** Versión de la fuente de la que salió este archivo. */
const val V4_TOKENS_VERSION = "${t.version}"

/** Marfil (claro, por omisión) y Noche (oscuro), con las mismas llaves. ${t.fuente} */
object V4Paleta {
${tema('Marfil', false, t.marfil)}

${tema('Noche', true, t.noche)}
}

/** Champaña: la firma junto con el negro. 300 = letra sobre negro; 700 = texto sobre claro; 500 solo filos, anillos y glifos grandes. */
object V4Oro {
${Object.entries(t.oro).map(([k, v]) => `    val ${k} = ${color(v)}`).join('\n')}
}

/** Negro de marca (botón principal, boleto, barra activa). */
val V4Negro = ${color(t.negro)}

/** Un color por módulo, solo en su tile (nunca decoración). \`Firma\` es negro cálido con glifo champaña. */
object V4Modulos {
${Object.entries(t.modulos).map(([k, v]) => `    val ${k} = ${color(v)}`).join('\n')}
}

/** El color grande de cada módulo (los dos extremos de su degradado): los mismos valores que el panel web y el iPhone. */
internal val V4_DEGRADADOS: Map<String, Pair<Color, Color>> = mapOf(
${Object.entries(t.degradados).map(([k, [a, b]]) => `    "${k}" to (${color(a)} to ${color(b)}),`).join('\n')}
)

/** Lo que más brilla sobre una tarjeta de color: la barra de hoy. */
internal val V4Brillo = ${color(t.brillo)}
`;

if (COMPROBAR) {
  const actual = existsSync(SALIDA) ? readFileSync(SALIDA, 'utf8').replace(/\r\n/g, '\n') : '';
  if (actual !== fuente) {
    console.error('\n✗ tokens v4: V4Paleta.kt no coincide con tokens-v4.json (corre el generador).');
    process.exit(1);
  }
  console.log('✓ tokens v4 al día');
} else {
  mkdirSync(dirname(SALIDA), { recursive: true });
  writeFileSync(SALIDA, fuente);
  console.log(`✓ tokens v4: ${SALIDA.replace(resolve(aqui, '../../../..') + '/', '')}`);
}
