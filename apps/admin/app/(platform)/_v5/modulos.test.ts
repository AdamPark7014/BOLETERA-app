import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ETIQUETA_BARRA, MODULO_DE_SECCION } from './modulos.ts';

// El catálogo importa módulos con alias de ruta que `node --test` no resuelve: se leen los ids de sección del archivo.
const catalogo = readFileSync(new URL('../events/_ticket/catalog.ts', import.meta.url), 'utf8');
const seccionesDelMenu = [...catalogo.matchAll(/^ {4}id: '([a-z]+)',/gm)].map((m) => m[1]!);

// En tablet y teléfono acostado la barra de abajo lleva TODOS los módulos, cada uno a un toque.
test('cada módulo del menú tiene icono y un nombre corto que cabe en la barra', () => {
  assert.ok(seccionesDelMenu.length >= 4, 'no se leyeron las secciones del catálogo');
  // 8 módulos + «Menú» = 9 celdas de ~80 px: comprobado en captura a 721 px el 25-12-2026 (con Taquilla, como la maqueta).
  assert.ok(seccionesDelMenu.length <= 8, 'más de 8 módulos ya no caben en la barra de 721 px');
  for (const id of seccionesDelMenu) {
    assert.ok(MODULO_DE_SECCION[id], `sin icono: ${id}`);
    const corto = ETIQUETA_BARRA[id];
    assert.ok(corto, `sin nombre corto en la barra: ${id}`);
    assert.ok(corto.length <= 12, `«${corto}» no cabe en una celda de la barra`);
  }
});
