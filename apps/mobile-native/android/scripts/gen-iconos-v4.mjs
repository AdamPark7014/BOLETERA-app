#!/usr/bin/env node
/**
 * Íconos del diseño v4 (Black Ticket · sistema v4, 21-12-2026).
 *
 * Los ÍCONOS DE MÓDULO definitivos (tiles a color) llegan aparte, como imágenes con alfa (WebP), a res/drawable/v5_mod_<id>.webp
 * (`V4IconoModulo` las busca por nombre). Mientras no lleguen (Adam, 21-12-2026: «NO integres los iconos de módulo actuales»),
 * este script solo deja los GLIFOS DE LÍNEA de cada módulo (Phosphor 2.1.1, MIT, peso regular) que `V4IconoModulo` pinta en un
 * tile neutro como respaldo, más los glifos sueltos de acciones (flechas, corazón, ojo, cubo…) que sí quedan.
 *
 *   res/drawable/v4_ln_<id>.xml                  glifo de línea del módulo (nunca ph_*: el candado iconos:movil no lo ve)
 *   res/drawable/v4_gl_<nombre>_<peso>.xml       glifos sueltos de la interfaz (flechas, corazón, ojo, cubo…)
 *   java/.../ui/v4/V4Catalogo.kt                 GENERADO: id, nombre, grupo, glifo, color y si es de firma
 *
 * Uso (desde la raíz del repo):
 *   node apps/mobile-native/android/scripts/gen-iconos-v4.mjs --fuente <carpeta con los SVG de Phosphor>
 *   node apps/mobile-native/android/scripts/gen-iconos-v4.mjs --check     no escribe: sale con 1 si algo no coincide
 *
 * La carpeta fuente puede ser `package/assets` del paquete npm `@phosphor-icons/core` (assets/fill/<n>-fill.svg) o una
 * carpeta plana con `<n>__fill.svg` (la de la maqueta: apps-2026-12-20/sistema-v4/fuente/phosphor).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const androidDir = resolve(aqui, '..');
const DRAWABLE = join(androidDir, 'app/src/main/res/drawable');
const CATALOGO = join(androidDir, 'app/src/main/java/mx/boletera/mobile/ui/v4/V4Catalogo.kt');

// id, nombre en pantalla, glifo Phosphor, color (clave de V4Modulos), grupo, firma (negro con glifo champaña), peso
const MODULOS = [
  ['musica', 'Música', 'music-notes', 'Violeta', 'categorias'],
  ['deportes', 'Deportes', 'basketball', 'Lima', 'categorias'],
  ['teatro', 'Teatro', 'mask-happy', 'Magenta', 'categorias'],
  ['comedia', 'Comedia', 'microphone-stage', 'Ambar', 'categorias'],
  ['festivales', 'Festivales', 'tent', 'Coral', 'categorias'],
  ['familiar', 'Familiar', 'users-three', 'Turquesa', 'categorias'],
  ['conferencias', 'Conferencias', 'presentation-chart', 'Azul', 'categorias'],
  ['arte', 'Arte', 'paint-brush-broad', 'Orquidea', 'categorias'],
  ['otros', 'Otros', 'sparkle', 'Pizarra', 'categorias'],
  ['boletos', 'Boletos', 'ticket', 'Firma', 'comprador', true],
  ['compras', 'Mis compras', 'shopping-cart', 'Azul', 'comprador'],
  ['transferencias', 'Transferencias', 'arrows-left-right', 'Turquesa', 'comprador'],
  ['guardados', 'Guardados', 'heart', 'Magenta', 'comprador'],
  ['siguiendo', 'Siguiendo', 'user-plus', 'Violeta', 'comprador'],
  ['reventa', 'Reventa', 'swap', 'Esmeralda', 'comprador'],
  ['abonos', 'Abonos', 'calendar-check', 'Lima', 'comprador'],
  ['recordatorios', 'Recordatorios', 'bell-ringing', 'Ambar', 'comprador'],
  ['seguridad', 'Datos y seguridad', 'shield-check', 'Pizarra', 'comprador'],
  ['apariencia', 'Apariencia', 'circle-half', 'Orquidea', 'comprador'],
  ['ayuda', 'Ayuda', 'chat-circle-dots', 'Coral', 'comprador'],
  ['tarjeta', 'Tarjeta', 'credit-card', 'Azul', 'pago'],
  ['spei', 'Transferencia SPEI', 'bank', 'Violeta', 'pago'],
  ['oxxo', 'Efectivo en OXXO', 'storefront', 'Coral', 'pago'],
  ['eventos', 'Eventos', 'calendar-star', 'Violeta', 'admin'],
  ['ordenes', 'Órdenes', 'receipt', 'Azul', 'admin'],
  ['reportes', 'Reportes', 'chart-bar', 'Orquidea', 'admin'],
  ['calendario', 'Calendario', 'calendar-dots', 'Coral', 'admin'],
  ['compradores', 'Compradores', 'users', 'Magenta', 'admin'],
  ['reembolsos', 'Reembolsos', 'arrow-u-up-left', 'Ambar', 'admin'],
  ['cupones', 'Cupones', 'seal-percent', 'Lima', 'admin'],
  ['recintos', 'Recintos y mapas', 'map-trifold', 'Turquesa', 'admin'],
  ['liquidaciones', 'Pagos y liquidaciones', 'bank', 'Esmeralda', 'admin'],
  ['equipo', 'Equipo', 'identification-badge', 'Pizarra', 'admin'],
  ['crear', 'Crear evento', 'plus', 'Firma', 'admin', true],
  ['vender', 'Vender', 'ticket', 'Firma', 'taquilla', true],
  ['entregar', 'Entregar', 'package', 'Azul', 'taquilla'],
  ['corte', 'Corte', 'calculator', 'Esmeralda', 'taquilla'],
  ['efectivo', 'Efectivo', 'money', 'Esmeralda', 'taquilla'],
  ['mixto', 'Mixto', 'coins', 'Turquesa', 'taquilla'],
  ['cortesia', 'Cortesía', 'gift', 'Magenta', 'taquilla'],
  ['escanear', 'Escanear', 'qr-code', 'Violeta', 'puerta'],
  ['envivo', 'En vivo', 'pulse', 'Esmeralda', 'puerta'],
  ['buscar', 'Buscar', 'magnifying-glass', 'Azul', 'puerta'],
  ['mas', 'Más', 'dots-three', 'Pizarra', 'comprador', false, 'bold'],
  ['a_reembolsos', 'Reembolsos por revisar', 'arrow-u-up-left', 'Ambar', 'alertas'],
  ['a_sinboletos', 'Pagadas sin boletos', 'ticket', 'Coral', 'alertas'],
  ['a_atorados', 'Pagos atorados', 'clock-countdown', 'Azul', 'alertas'],
  ['a_contracargos', 'Contracargos abiertos', 'warning', 'Magenta', 'alertas'],
];

// Glifos sueltos de la interfaz v4 (no son módulos): res/drawable/v4_gl_<nombre>_<peso>.xml. Se usan por `V4Gl`.
const GLIFOS = [
  ['arrow-counter-clockwise', 'bold'], ['arrows-out', 'bold'], ['arrow-right', 'bold'], ['arrow-up-right', 'bold'], ['bell', 'regular'],
  ['calendar-blank', 'fill'], ['calendar-plus', 'bold'], ['caret-down', 'bold'], ['caret-left', 'bold'], ['caret-right', 'bold'], ['caret-up', 'bold'],
  ['check', 'bold'], ['check-circle', 'fill'], ['clock', 'regular'], ['cube', 'fill'], ['dots-three', 'bold'], ['export', 'bold'],
  ['eye', 'fill'], ['heart', 'bold'], ['heart', 'fill'], ['house', 'fill'], ['house', 'regular'], ['magnifying-glass', 'bold'],
  ['magnifying-glass', 'fill'], ['magnifying-glass', 'regular'], ['map-pin', 'fill'], ['map-trifold', 'bold'], ['map-trifold', 'fill'],
  ['minus', 'bold'], ['navigation-arrow', 'fill'], ['pencil-simple', 'bold'], ['plus', 'bold'], ['qr-code', 'bold'], ['sparkle', 'fill'],
  ['ticket', 'fill'], ['ticket', 'regular'], ['trend-up', 'bold'], ['user-circle', 'fill'], ['user-circle', 'regular'], ['warning-circle', 'fill'],
  ['wifi-slash', 'bold'], ['x', 'bold'],
  // Inicio con boleto (accesos y reintentar)
  ['paper-plane-tilt', 'fill'], ['calendar-plus', 'fill'], ['qr-code', 'fill'], ['arrow-clockwise', 'bold'],
  // Buscar (recientes, populares, filtros)
  ['clock-counter-clockwise', 'regular'], ['arrow-up-left', 'regular'], ['fire', 'fill'], ['sliders-horizontal', 'fill'],
  // Boletos (Reventa y «¿Compraste sin cuenta?»)
  ['tag', 'regular'], ['receipt', 'regular'],
  // Pago y Compra terminada (candado, copiar, butaca, cuenta atrás, avisos, banco)
  ['lock-simple', 'fill'], ['copy', 'fill'], ['armchair', 'fill'], ['clock-countdown', 'fill'], ['info', 'fill'], ['warning', 'fill'],
  ['warning-octagon', 'fill'], ['bank', 'fill'], ['arrow-u-up-left', 'regular'], ['seal-check', 'fill'], ['envelope-simple', 'fill'],
  // Perfil y entrada (salir, Google, Apple, ver contraseña)
  ['sign-out', 'regular'], ['google-logo', 'fill'], ['apple-logo', 'fill'], ['eye', 'regular'], ['eye-slash', 'regular'],
  // Reventa y transferencias (garantías, pago, quitar, depósito, código, bandeja, etiqueta, fecha y lugar)
  ['shield-check', 'fill'], ['credit-card', 'fill'], ['x-circle', 'fill'], ['currency-circle-dollar', 'fill'], ['key', 'fill'], ['tray', 'fill'],
  ['tag', 'fill'], ['calendar-dots', 'regular'], ['map-pin', 'regular'],
  // Lista de espera (agotado, tiempo vencido, quiénes van, avisar)
  ['hourglass-high', 'fill'], ['users-three', 'fill'], ['bell', 'fill'],
];

const args = process.argv.slice(2);
const COMPROBAR = args.includes('--check');
const iF = args.indexOf('--fuente');
const FUENTE = iF >= 0 ? resolve(args[iF + 1] ?? '') : null;
const fallar = (m) => { console.error(`\n✗ íconos v4: ${m}`); process.exit(1); };

function leerGlifo(nombre, peso) {
  const candidatos = [
    join(FUENTE, `${nombre}__${peso}.svg`),
    join(FUENTE, peso, peso === 'regular' ? `${nombre}.svg` : `${nombre}-${peso}.svg`),
    join(FUENTE, 'assets', peso, peso === 'regular' ? `${nombre}.svg` : `${nombre}-${peso}.svg`),
  ];
  const ruta = candidatos.find(existsSync);
  if (!ruta) fallar(`falta el glifo ${nombre} (${peso}) en ${FUENTE}`);
  const svg = readFileSync(ruta, 'utf8');
  const trazos = [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
  if (trazos.length === 0 || /<(circle|rect|line|polygon|polyline|ellipse)\b/.test(svg)) fallar(`${nombre}: el SVG no es de trazos simples`);
  return trazos.join('');
}

const xml = (m, d) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Phosphor Icons 2.1.1 (MIT) · ${m[2]} · ${m[6] ?? 'regular'}. Glifo «${m[1]}» (diseño v4). GENERADO por android/scripts/gen-iconos-v4.mjs: no editar a mano. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="256"
    android:viewportHeight="256">
    <path
        android:fillColor="#FF000000"
        android:pathData="${d}" />
</vector>
`;

const kotlin = () => {
  const filas = MODULOS.map((m) => {
    const [id, nombre, , color, grupo, firma] = m;
    return `    V4Modulo("${id}", "${nombre}", "${grupo}", R.drawable.v4_ln_${id}, V4Modulos.${color}, ${firma ? 'true' : 'false'}),`;
  }).join('\n');
  return `// =============================================================================
//  GENERADO · NO EDITAR A MANO
//  Generador : apps/mobile-native/android/scripts/gen-iconos-v4.mjs (lista de módulos del diseño v4)
//  Cambiar   : edita la lista MODULOS del generador y vuelve a correrlo.
// =============================================================================
package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.R

/** Los módulos del diseño v4: un glifo de línea (respaldo) y un color por módulo, el mismo en app, web y admin. */
val V4Catalogo: List<V4Modulo> = listOf(
${filas}
)
`;
};

const esperado = new Map();
if (COMPROBAR) {
  esperado.set(CATALOGO, kotlin());
  for (const m of MODULOS) {
    const f = join(DRAWABLE, `v4_ln_${m[0]}.xml`);
    if (!existsSync(f)) fallar(`falta ${f}`);
  }
  if (!existsSync(CATALOGO) || readFileSync(CATALOGO, 'utf8').replace(/\r\n/g, '\n') !== kotlin()) fallar('V4Catalogo.kt no coincide con la lista');
  for (const [n, peso] of GLIFOS) {
    if (!existsSync(join(DRAWABLE, `v4_gl_${n.replace(/-/g, '_')}_${peso}.xml`))) fallar(`falta el glifo ${n} (${peso})`);
  }
  console.log(`✓ íconos v4: ${MODULOS.length} módulos y ${GLIFOS.length} glifos`);
  process.exit(0);
}

if (!FUENTE) fallar('pasa --fuente <carpeta con los SVG de Phosphor>');
mkdirSync(DRAWABLE, { recursive: true });
mkdirSync(dirname(CATALOGO), { recursive: true });
for (const m of MODULOS) {
  const peso = m[6] ?? 'regular';
  const d = leerGlifo(m[2], peso);
  writeFileSync(join(DRAWABLE, `v4_ln_${m[0]}.xml`), xml([null, m[0], m[2], null, null, null, peso], d));
}
for (const [n, peso] of GLIFOS) {
  const d = leerGlifo(n, peso);
  writeFileSync(join(DRAWABLE, `v4_gl_${n.replace(/-/g, '_')}_${peso}.xml`), xml([null, `${n}_${peso}`, n, null, null, null, peso], d));
}
writeFileSync(CATALOGO, kotlin());
console.log(`✓ íconos v4: ${MODULOS.length} módulos, ${GLIFOS.length} glifos y catálogo escritos`);
