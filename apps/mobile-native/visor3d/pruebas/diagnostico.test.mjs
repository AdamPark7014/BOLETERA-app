// Pruebas de las reglas del diagnóstico del visor (cuándo un lienzo cuenta como «dibujado» y cuándo hay que caer al plano), sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
// Contexto: en iPhone el visor avisó «listo» y la persona veía un rectángulo negro; `listo` solo prueba que hay lienzo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const almacen = join(raiz, 'node_modules/.pnpm');
const carpeta = readdirSync(almacen)
  .filter((d) => /^esbuild@\d/.test(d))
  .sort()
  .pop();
const esbuild = createRequire(join(almacen, carpeta, 'package.json'))(
  join(almacen, carpeta, 'node_modules/esbuild')
);

const salida = join(aqui, '../.salida');
mkdirSync(salida, { recursive: true });
await esbuild.build({
  entryPoints: { reglas: join(aqui, '../src/diagnostico-reglas.ts') },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const {
  contarPintados,
  muestraConImagen,
  veredicto,
  esCuadroDeMuestra,
  MINIMO_PINTADOS,
  recuperacionTerminada,
  lienzoNegroSinMedir,
  lienzoSinContextoDefinitivo,
  SEGUNDOS_SIN_CONTEXTO,
  DIBUJOS_PARA_RECUPERAR,
} = await import(pathToFileURL(join(salida, 'reglas.mjs')).href);

/** Una imagen RGBA de `n` píxeles, todos del mismo color. */
const lisa = (n, [r, g, b, a]) =>
  Uint8ClampedArray.from({ length: n * 4 }, (_, i) => [r, g, b, a][i % 4]);

const sano = {
  segundos: 0,
  dibujos: 0,
  imagenes: 0,
  vacios: 0,
  ancho: 390,
  alto: 400,
  contextoFallido: false,
};

test('un lienzo todo negro (o transparente) no tiene píxeles con luz', () => {
  assert.equal(contarPintados(lisa(100, [0, 0, 0, 255])).pintados, 0);
  assert.equal(
    contarPintados(lisa(100, [5, 5, 6, 255])).pintados,
    0,
    'el fondo casi negro de la escena no cuenta'
  );
  assert.equal(
    contarPintados(lisa(100, [255, 255, 255, 0])).pintados,
    0,
    'lo transparente no cuenta aunque su color sea claro'
  );
  assert.equal(muestraConImagen(contarPintados(lisa(100, [0, 0, 0, 255]))), false);
});

test('un lienzo con el escenario y las gradas sí cuenta', () => {
  const datos = lisa(400, [3, 3, 4, 255]);
  // Un renglón de 20 píxeles dorados.
  for (let i = 0; i < 20; i++) datos.set([214, 178, 122, 255], i * 4);
  const p = contarPintados(datos);
  assert.equal(p.pintados, 20);
  assert.equal(p.maximo, 214);
  assert.equal(p.total, 400);
  assert.equal(muestraConImagen(p), true);
});

test('un par de píxeles sueltos no bastan: puede ser un destello', () => {
  const datos = lisa(400, [0, 0, 0, 255]);
  for (let i = 0; i < MINIMO_PINTADOS - 1; i++) datos.set([255, 255, 255, 255], i * 4);
  assert.equal(muestraConImagen(contarPintados(datos)), false);
});

test('las lecturas incompletas no truenan', () => {
  assert.deepEqual(contarPintados(new Uint8ClampedArray(0)), { pintados: 0, maximo: 0, total: 0 });
  assert.equal(contarPintados([200, 200, 200]).total, 0, 'tres canales no son un píxel');
});

test('mientras es pronto o todo va bien no hay veredicto', () => {
  assert.equal(veredicto({ ...sano, segundos: 2 }), null);
  assert.equal(
    veredicto({ ...sano, segundos: 9, dibujos: 40, vacios: 1 }),
    null,
    'una muestra vacía no condena'
  );
});

test('con imagen vista, nada condena (aunque luego el tiempo corra)', () => {
  assert.equal(veredicto({ ...sano, segundos: 300, dibujos: 9000, imagenes: 1, vacios: 8 }), null);
  assert.equal(veredicto({ ...sano, segundos: 60, imagenes: 1, contextoFallido: true }), null);
});

test('el contexto que no se pudo crear condena de inmediato', () => {
  assert.equal(veredicto({ ...sano, contextoFallido: true })?.codigo, 'contexto-no-creado');
});

test('un lienzo de 0 px condena a los 6 s, no antes (el primer diseño puede tardar)', () => {
  assert.equal(veredicto({ ...sano, segundos: 5, ancho: 0 }), null);
  assert.equal(veredicto({ ...sano, segundos: 6, ancho: 0 })?.codigo, 'lienzo-cero');
  assert.equal(veredicto({ ...sano, segundos: 6, alto: 0, dibujos: 10 })?.codigo, 'lienzo-cero');
});

test('sin una sola llamada de dibujo a los 10 s no hay escena', () => {
  assert.equal(veredicto({ ...sano, segundos: 9 }), null);
  assert.equal(veredicto({ ...sano, segundos: 10 })?.codigo, 'sin-dibujo');
});

test('dibujando pero siempre en negro: lienzo vacío a los 12 s y con dos muestras', () => {
  assert.equal(
    veredicto({ ...sano, segundos: 12, dibujos: 90, vacios: 1 }),
    null,
    'con una sola muestra se espera'
  );
  assert.equal(veredicto({ ...sano, segundos: 11, dibujos: 90, vacios: 3 }), null);
  const v = veredicto({ ...sano, segundos: 12, dibujos: 90, vacios: 2 });
  assert.equal(v?.codigo, 'lienzo-vacio');
  assert.ok(v.mensaje.length > 10, 'el mensaje es legible');
});

test('un teléfono muy lento (pocas muestras) cae a los 25 s y no antes', () => {
  assert.equal(veredicto({ ...sano, segundos: 24, dibujos: 5, vacios: 1 }), null);
  assert.equal(
    veredicto({ ...sano, segundos: 25, dibujos: 5, vacios: 1 })?.codigo,
    'sin-primer-cuadro'
  );
});

test('los cuadros que se miran: los primeros, las potencias de dos y luego cada 1024', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(esCuadroDeMuestra), [1, 2, 3, 4, 8]);
  assert.equal(esCuadroDeMuestra(1024), true);
  assert.equal(esCuadroDeMuestra(2048), true);
  assert.equal(esCuadroDeMuestra(1500), false);
  assert.equal(esCuadroDeMuestra(-4), false);
  // En una hora a 60 cuadros por segundo se mira una fracción mínima de los cuadros.
  let mirados = 0;
  for (let c = 1; c <= 216000; c++) if (esCuadroDeMuestra(c)) mirados++;
  assert.ok(mirados < 250, `se miraron ${mirados} cuadros de 216000`);
});

// Ronda 8: `contexto-perdido` intermitente. La recuperación se daba por buena con «ningún lienzo está perdido» y «más llamadas de dibujo»:
// un lienzo nuevo SIN contexto no está «perdido», y el lienzo viejo (ya perdido) seguía contando llamadas de dibujo hasta desmontarse.
const viva = { lienzoSano: true, lienzoMedido: true, dibujosSanos: 500, dibujosSanosAntes: 100 };

test('recuperación: con contexto vivo, medido y dibujando de nuevo, sí', () => {
  assert.equal(recuperacionTerminada(viva), true);
});

test('recuperación: un lienzo nuevo sin contexto (o perdido) no cuenta aunque haya muchos dibujos', () => {
  assert.equal(recuperacionTerminada({ ...viva, lienzoSano: false }), false);
});

test('recuperación: un lienzo que sigue en 300x150 sin medir no cuenta', () => {
  assert.equal(recuperacionTerminada({ ...viva, lienzoMedido: false }), false);
});

test('recuperación: pocos dibujos sanos desde la pérdida no bastan; el límite es exacto', () => {
  assert.equal(recuperacionTerminada({ ...viva, dibujosSanos: 100 }), false);
  assert.equal(
    recuperacionTerminada({ ...viva, dibujosSanos: 100 + DIBUJOS_PARA_RECUPERAR }),
    false
  );
  assert.equal(
    recuperacionTerminada({ ...viva, dibujosSanos: 100 + DIBUJOS_PARA_RECUPERAR + 1 }),
    true
  );
});

test('lienzo sin medir: solo es negro definitivo con los empujones agotados y sin una sola imagen', () => {
  assert.equal(lienzoNegroSinMedir({ sinMedir: true, intentosAgotados: true, imagenes: 0 }), true);
  assert.equal(
    lienzoNegroSinMedir({ sinMedir: true, intentosAgotados: false, imagenes: 0 }),
    false
  );
  assert.equal(lienzoNegroSinMedir({ sinMedir: true, intentosAgotados: true, imagenes: 1 }), false);
  assert.equal(
    lienzoNegroSinMedir({ sinMedir: false, intentosAgotados: true, imagenes: 0 }),
    false
  );
});

test('lienzo rearmado sin contexto: avisa solo si ese lienzo se lo negaron y lleva unos segundos así, aunque antes hubiera imágenes', () => {
  const base = { sinContexto: true, contextoNegado: true, segundosSeguidos: SEGUNDOS_SIN_CONTEXTO };
  assert.equal(lienzoSinContextoDefinitivo(base), true);
  assert.equal(
    lienzoSinContextoDefinitivo({ ...base, segundosSeguidos: SEGUNDOS_SIN_CONTEXTO - 1 }),
    false
  );
  // Si el lienzo sí tiene contexto, o nunca se lo negaron (aún no lo pide: contenedor sin medida), no se avisa.
  assert.equal(lienzoSinContextoDefinitivo({ ...base, sinContexto: false }), false);
  assert.equal(lienzoSinContextoDefinitivo({ ...base, contextoNegado: false }), false);
});
