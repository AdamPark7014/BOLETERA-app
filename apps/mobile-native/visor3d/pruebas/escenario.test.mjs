// Pruebas del escenario del dibujo realista, sin navegador:
//   node --test apps/mobile-native/visor3d/pruebas/
//  - quién sale en el escenario según la categoría del evento (`elencoCategoria.ts`);
//  - los colores de zona de la capa «Precio» (`capasRealistas.ts`): vivos, separados y con el matiz del plano 2D;
//  - la corrección de la convergencia vertical de la vista general (`proyeccionVertical.ts`): la pantalla deja de salir en trapecio;
//  - el piso libre entre la cancha y las gradas (`huecoCancha.ts`) y lo que cabe ahí (`arenaPlantilla.ts`): mesa, bancas, túneles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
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
  entryPoints: {
    elencoCategoria: join(raiz, 'packages/venue-3d/src/elencoCategoria.ts'),
    proyeccionVertical: join(raiz, 'packages/venue-3d/src/proyeccionVertical.ts'),
    capasRealistas: join(raiz, 'packages/venue-3d/src/capasRealistas.ts'),
    huecoCancha: join(raiz, 'packages/venue-3d/src/huecoCancha.ts'),
    arenaPlantilla: join(raiz, 'packages/venue-3d/src/arenaPlantilla.ts'),
  },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
});
const { elencoDeCategoria, tipoDeRecinto, BUTACAS_ARENA } = await import(
  pathToFileURL(join(salida, 'elencoCategoria.mjs')).href
);
const { correccionDe, proyeccionCorregida, giroLateral, proyeccionLateral } = await import(
  pathToFileURL(join(salida, 'proyeccionVertical.mjs')).href
);
const { zonasVivas } = await import(pathToFileURL(join(salida, 'capasRealistas.mjs')).href);
const { huecoDeCancha, ocupacionDeCancha } = await import(
  pathToFileURL(join(salida, 'huecoCancha.mjs')).href
);
const { plantillaArena, MITAD_LARGO } = await import(
  pathToFileURL(join(salida, 'arenaPlantilla.mjs')).href
);

test('elenco: música con el elenco musical; comedia con micrófono y banco; todo lo demás, escenario vacío', () => {
  for (const c of ['MUSIC', 'music', 'Música', 'FESTIVAL', 'Concierto'])
    assert.equal(elencoDeCategoria(c), 'musica', c);
  for (const c of ['COMEDY', 'STANDUP', 'Stand-up', 'comedia', 'Comedia en vivo'])
    assert.equal(elencoDeCategoria(c), 'comedia', c);
  for (const c of [
    'SPORTS',
    'THEATER',
    'CONFERENCE',
    'WORKSHOP',
    'FAMILY',
    'CINEMA',
    'OTHER',
    'deportes',
    'Lucha libre',
  ])
    assert.equal(elencoDeCategoria(c), 'ninguno', c);
});

test('elenco: sin categoría o con datos raros nunca inventa un piano', () => {
  for (const c of [undefined, null, '', '   ', 42, {}, []])
    assert.equal(elencoDeCategoria(c), 'ninguno', String(c));
});

test('recinto: arena con más de 9,000 butacas o con cancha; sala con menos', () => {
  assert.equal(tipoDeRecinto(5634, 'stage'), 'sala');
  assert.equal(tipoDeRecinto(1027, 'stage'), 'sala');
  assert.equal(tipoDeRecinto(BUTACAS_ARENA + 1, 'stage'), 'arena');
  assert.equal(tipoDeRecinto(22300, 'stage'), 'arena');
  assert.equal(tipoDeRecinto(100, 'field'), 'arena');
});

// --- cámara a la altura del ojo, inclinada hacia abajo, mirando una pared vertical (la pantalla) a 40 m
const DEG = Math.PI / 180;
function perspectiva(fovV, aspecto, n = 0.1, f = 500) {
  const t = Math.tan(fovV / 2);
  // columnas (como three)
  return [
    1 / (t * aspecto),
    0,
    0,
    0,
    0,
    1 / t,
    0,
    0,
    0,
    0,
    -(f + n) / (f - n),
    -1,
    0,
    0,
    (-2 * f * n) / (f - n),
    0,
  ];
}
function proyecta(P, e) {
  const [x, y, z] = e;
  const cx = P[0] * x + P[4] * y + P[8] * z + P[12];
  const cy = P[1] * x + P[5] * y + P[9] * z + P[13];
  const cw = P[3] * x + P[7] * y + P[11] * z + P[15];
  return [cx / cw, cy / cw];
}
function aOjo(w, inclinacion) {
  // cámara en el origen, mirando hacia −z del mundo e inclinada `inclinacion` hacia abajo
  const fw = [0, -Math.sin(inclinacion), -Math.cos(inclinacion)];
  const up = [0, Math.cos(inclinacion), -Math.sin(inclinacion)];
  return [w[0], w[0] * 0 + w[1] * up[1] + w[2] * up[2], -(w[1] * fw[1] + w[2] * fw[2])];
}
const ancho = (P, incl, x, yAlto, yBajo, z) => {
  const [a] = proyecta(P, aOjo([x, yAlto, z], incl));
  const [b] = proyecta(P, aOjo([x, yBajo, z], incl));
  return { arriba: a, abajo: b };
};

test('convergencia vertical: sin corregir la pantalla sale en trapecio; con la corrección sus lados quedan casi paralelos', () => {
  const fovV = 62 * DEG;
  const P = perspectiva(fovV, 0.46);
  const incl = 24 * DEG;
  // borde derecho de una pantalla de 14 m de ancho y 6 m de alto, a 40 m
  const sin = ancho(P, incl, 7, 3, -3, -40);
  assert.ok(
    sin.arriba - sin.abajo > 0.04,
    `sin corregir debería abrirse arriba: ${sin.arriba} vs ${sin.abajo}`
  );
  const Pc = proyeccionCorregida(P, incl, fovV, 1);
  const con = ancho(Pc, incl, 7, 3, -3, -40);
  assert.ok(
    Math.abs(con.arriba - con.abajo) < 0.004,
    `corregida debería quedar vertical: ${con.arriba} vs ${con.abajo}`
  );
  // con 0.85 queda casi recta (el trapecio se reduce a una décima o menos)
  const P85 = proyeccionCorregida(P, incl, fovV, 0.85);
  const c85 = ancho(P85, incl, 7, 3, -3, -40);
  assert.ok(
    Math.abs(c85.arriba - c85.abajo) < Math.abs(sin.arriba - sin.abajo) * 0.2,
    `${c85.arriba - c85.abajo}`
  );
});

test('convergencia vertical: lo que estaba al centro del cuadro sigue en el centro (no se corre la imagen)', () => {
  const fovV = 55 * DEG;
  const P = perspectiva(fovV, 0.46);
  const incl = 20 * DEG;
  const centro = [0, -Math.sin(incl) * 60, -Math.cos(incl) * 60];
  const [x0, y0] = proyecta(P, aOjo(centro, incl));
  assert.ok(Math.abs(x0) < 1e-9 && Math.abs(y0) < 1e-9);
  const [x1, y1] = proyecta(proyeccionCorregida(P, incl, fovV, 0.85), aOjo(centro, incl));
  assert.ok(Math.abs(x1) < 1e-9 && Math.abs(y1) < 1e-6, `${x1}, ${y1}`);
});

test('convergencia vertical: sin inclinación o desde arriba no toca la proyección', () => {
  const P = perspectiva(50 * DEG, 0.5);
  assert.deepEqual(proyeccionCorregida(P, 0, 50 * DEG, 0.85), P);
  assert.equal(correccionDe(0, 0.85), 0);
  assert.equal(correccionDe(-5, 0.85), 0);
  assert.ok(correccionDe(20, 0.85) > 0.84);
  assert.ok(correccionDe(40, 0.85) < correccionDe(28, 0.85));
  assert.equal(correccionDe(60, 0.85), 0);
  assert.equal(correccionDe(Number.NaN, 0.85), 0);
});

test('la bandera realista queda apagada por omisión (la encienden web e iPhone desde su lado)', () => {
  const main = readFileSync(join(aqui, '../src/main.tsx'), 'utf8');
  // Estado inicial y lectura de `cargar`: sin `realista` en los datos, el dibujo de siempre.
  assert.match(main, /\n\s*realista: false,/);
  assert.match(main, /realista: datos\.realista \?\? false/);
  // Y el ligero (poca GPU o memoria) siempre cae al dibujo de siempre aunque la app lo pida.
  assert.match(main, /realista=\{e\.realista && !e\.ligero\}/);
  const viewer = readFileSync(
    join(aqui, '../../../../packages/venue-3d/src/Venue3DViewer.tsx'),
    'utf8'
  );
  assert.match(viewer, /realista = false,/);
});

test('capa Precio: cada zona sale con su matiz del plano 2D, saturada y bien separada de las demás (la más cara ya no sale gris verdoso)', () => {
  // Las zonas del Metropolitano tal cual las manda el mapa (tonos apagados de la paleta dorada de las apps).
  const crudos = ['#C6A56D', '#D8C08A', '#B07A4F', '#C9847A', '#8EAFD0', '#8EAE96', '#9C86B8'];
  const vivos = zonasVivas(crudos);
  assert.equal(vivos.size, crudos.length);
  const hsl = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d + 6) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
    }
    return { h: h * 60, s, l };
  };
  for (const c of crudos) {
    const antes = hsl(c);
    const despues = hsl(vivos.get(c));
    assert.ok(despues.s >= 0.5, `${c}: saturación ${despues.s.toFixed(2)} baja`);
    // En sRGB (lo que se ve): el extremo oscuro del rango es un tono medio y el claro un champaña, nunca negro ni blanco.
    assert.ok(despues.l >= 0.48 && despues.l <= 0.75, `${c}: luminosidad ${despues.l.toFixed(2)}`);
    const dh = Math.min(Math.abs(antes.h - despues.h), 360 - Math.abs(antes.h - despues.h));
    assert.ok(dh < 6, `${c}: el matiz se movió ${dh.toFixed(1)} grados`);
  }
  // La zona más clara (la más cara del mapa) sale más clara que la más oscura.
  assert.ok(hsl(vivos.get('#D8C08A')).l > hsl(vivos.get('#B07A4F')).l + 0.05);
  // Y ninguna zona se confunde con otra: todas salen a más de 12 grados de matiz o 0.06 de luminosidad.
  const lista = crudos.map((c) => hsl(vivos.get(c)));
  for (let i = 0; i < lista.length; i++)
    for (let j = i + 1; j < lista.length; j++) {
      const dh = Math.min(
        Math.abs(lista[i].h - lista[j].h),
        360 - Math.abs(lista[i].h - lista[j].h)
      );
      assert.ok(
        dh > 12 || Math.abs(lista[i].l - lista[j].l) > 0.06,
        `${crudos[i]} y ${crudos[j]} se parecen`
      );
    }
  // Un mapa de un solo color (sin zonas) no inventa diferencias ni truena.
  assert.equal(zonasVivas(['#C6A56D', '#C6A56D']).size, 1);
  assert.equal(zonasVivas([]).size, 0);
});

test('corrección lateral: sin desvío no hace nada; con desvío gira hacia la pared, con tope, y se apaga al mirar de lado o muy inclinado', () => {
  const alFrente = { x: 0, z: 1 };
  // Cámara mirando justo a la pared: nada que corregir.
  assert.equal(giroLateral(alFrente, { x: 0, z: 1 }, 5), 0);
  // Desviada 20° hacia un lado: gira 0.6 de ese ángulo hacia la pared (rumbo creciente a la derecha de la pared, decreciente a la izquierda).
  const a20 = (20 * Math.PI) / 180;
  const mira = { x: Math.sin(a20), z: Math.cos(a20) };
  const g = giroLateral(mira, alFrente, 5);
  assert.ok(Math.abs(g + a20 * 0.6) < 1e-9, `${g}`);
  const gInv = giroLateral({ x: -mira.x, z: mira.z }, alFrente, 5);
  assert.ok(Math.abs(gInv - a20 * 0.6) < 1e-9, `${gInv}`);
  // Tope de 20°.
  const a40 = (40 * Math.PI) / 180;
  assert.ok(
    Math.abs(giroLateral({ x: Math.sin(a40), z: Math.cos(a40) }, alFrente, 0)) <=
      (20 * Math.PI) / 180 + 1e-9
  );
  // Mirando casi de lado a la pared, o muy inclinada hacia abajo (la vista general), no corrige; datos raros tampoco rompen.
  const a80 = (80 * Math.PI) / 180;
  assert.equal(giroLateral({ x: Math.sin(a80), z: Math.cos(a80) }, alFrente, 5), 0);
  assert.equal(giroLateral(mira, alFrente, 40), 0);
  assert.equal(giroLateral({ x: Number.NaN, z: 1 }, alFrente, 5), 0);
  assert.equal(giroLateral({ x: 0, z: 0 }, alFrente, 5), 0);
});

test('corrección lateral: el punto al frente de la cámara sigue al centro del cuadro y una vertical del mundo sigue vertical', () => {
  // Proyección en perspectiva de 60° vertical y cuadro de teléfono (0.46), como la de three.
  const f = 1 / Math.tan((60 * Math.PI) / 360);
  const aspecto = 0.46;
  const n = 0.1;
  const l = 100;
  const P = [
    f / aspecto,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (l + n) / (n - l),
    -1,
    0,
    0,
    (2 * l * n) / (n - l),
    0,
  ];
  const giro = (15 * Math.PI) / 180;
  const Q = proyeccionLateral(P, [0, 1, 0], giro);
  const ndc = (M, x, y, z) => {
    const cx = M[0] * x + M[4] * y + M[8] * z + M[12];
    const cy = M[1] * x + M[5] * y + M[9] * z + M[13];
    const cw = M[3] * x + M[7] * y + M[11] * z + M[15];
    return [cx / cw, cy / cw];
  };
  const [cx, cy] = ndc(Q, 0, 0, -10);
  assert.ok(Math.abs(cx) < 1e-9 && Math.abs(cy) < 1e-9, `${cx}, ${cy}`);
  // Giro cero: la misma proyección.
  assert.deepEqual(proyeccionLateral(P, [0, 1, 0], 0), P);
});

test('piso de la cancha: mide el hueco hasta la primera grada en cada sentido, también con la cancha girada', () => {
  const pose = { x: 10, z: -4, width: 15, depth: 28, rotation: 0 };
  const seats = [
    { px: 10 + 16, pz: -4 }, // lado +x a 16
    { px: 10 - 19, pz: -4 + 3 }, // lado −x a 19
    { px: 10, pz: -4 + 25 }, // cabecera +z a 25
    { px: 10 + 1, pz: -4 - 22 }, // cabecera −z a 22
    { px: 10 + 30, pz: -4 + 40, decorative: true }, // decorativa: no cuenta
    { px: 10 + 12, pz: -4 + 20 }, // en la esquina: ni lado ni cabecera
  ];
  const h = huecoDeCancha(seats, pose);
  assert.equal(h.xp, 16);
  assert.equal(h.xn, 19);
  assert.equal(h.zp, 25);
  assert.equal(h.zn, 22);
  // Sin butacas, todo es infinito.
  assert.equal(huecoDeCancha([], pose).xp, Infinity);
  // Girada 90 grados: lo que estaba a +x de la cancha cae ahora en el eje largo del mundo.
  const girada = huecoDeCancha([{ px: 10, pz: -4 - 16 }], { ...pose, rotation: Math.PI / 2 });
  assert.ok(
    Math.abs(girada.xp - 16) < 1e-9 || Math.abs(girada.xn - 16) < 1e-9,
    JSON.stringify(girada)
  );
});

test('plantilla de arena: pone mesa, bancas y túneles solo si caben y nada se mete en las gradas', () => {
  const holgado = plantillaArena(15, { xn: 20, xp: 20, zn: 30, zp: 30 });
  assert.ok(holgado.mesa && holgado.tunel.n && holgado.tunel.p);
  assert.ok(holgado.solidas.length > 50 && holgado.brillo.length > 0);
  // Apretado: sin mesa (los dos lados chicos) ni túnel en la cabecera −z.
  const apretado = plantillaArena(15, { xn: 10, xp: 10, zn: 20, zp: 30 });
  assert.ok(!apretado.mesa && !apretado.tunel.n && apretado.tunel.p);
  // Si solo un lado es chico, la mesa se va al otro.
  assert.ok(plantillaArena(15, { xn: 20, xp: 10, zn: 20, zp: 30 }).mesa);
  // Sin datos del hueco se supone que sobra.
  assert.ok(plantillaArena(15).mesa);
  // Ninguna caja pasa del hueco que se dio (con 0.1 m de tolerancia): ni al lado, ni en las cabeceras.
  const hueco = { xn: 14, xp: 14, zn: 24, zp: 23 };
  const t = plantillaArena(15, hueco);
  for (const c of [...t.solidas, ...t.brillo]) {
    assert.ok(c.p[0] + c.s[0] / 2 <= hueco.xp + 0.1, `x+ ${JSON.stringify(c)}`);
    assert.ok(c.p[2] - c.s[2] / 2 >= -hueco.zn - 0.1, `z- ${JSON.stringify(c)}`);
    assert.ok(c.p[2] + c.s[2] / 2 <= hueco.zp + 0.1, `z+ ${JSON.stringify(c)}`);
  }
  // Las cajas no tocan la cancha (la mitad del largo es 14 m, la del ancho 7.5 m).
  for (const c of t.solidas) {
    const dentro =
      Math.abs(c.p[0]) - c.s[0] / 2 < 7.5 - 0.05 &&
      Math.abs(c.p[2]) - c.s[2] / 2 < MITAD_LARGO - 0.05;
    assert.ok(!dentro, `en la cancha ${JSON.stringify(c)}`);
  }
});

test('piso con butacas de verdad pegadas a los lados: túneles y gradas bajas en las cabeceras, nada sobre butacas ni sobre la cancha', () => {
  // Como la arena de prueba: butacas de cancha a 8.6 m del centro a lo largo de los lados, y el aro de gradas a ~30 m en las cabeceras.
  const cm = 0.1;
  const pose = { x: 0, z: 0, width: 15 * cm, depth: 28 * cm, rotation: 0 };
  const seats = [];
  for (let z = -13; z <= 13; z += 0.6)
    for (const sx of [-1, 1]) seats.push({ px: sx * 8.6 * cm, pz: z * cm });
  for (let x = -14; x <= 14; x += 0.6)
    for (const sz of [-1, 1]) seats.push({ px: x * cm, pz: sz * 30.5 * cm });
  const h = huecoDeCancha(seats, pose);
  assert.ok(
    Math.abs(h.xp / cm - 8.6) < 0.01 && Math.abs(h.zp / cm - 30.5) < 0.01,
    JSON.stringify(h)
  );
  const oc = ocupacionDeCancha(seats, pose);
  assert.equal(oc.libre(-1, -1, 1, 1), true); // el centro de la cancha
  assert.equal(oc.libre(8, -2, 9, 2), false); // sobre las butacas del lado
  assert.equal(oc.libre(-1, 29, 1, 31), false); // sobre las del fondo
  assert.equal(oc.libre(-60, 0, 60, 1), false); // fuera del mapa no cuenta como libre
  const t = plantillaArena(15, h, oc);
  assert.ok(
    t.mesa && t.cabeceraMesa !== 0,
    'los lados tienen butacas de verdad: la mesa va en una cabecera'
  );
  // La mesa (5.6 m) y su banca quedan a un lado y otro del túnel, detrás de la valla y sin tocar el carril del túnel.
  const zMesa = t.solidas.filter(
    (c) => Math.abs(c.p[2]) > 15 && Math.abs(c.p[2]) < 19 && c.p[0] > 3.5
  );
  assert.ok(zMesa.length > 30, `piezas de la mesa: ${zMesa.length}`);
  for (const c of zMesa) assert.ok(c.p[0] - c.s[0] / 2 > 3.3, JSON.stringify(c));
  assert.ok(t.tunel.n && t.tunel.p, 'las cabeceras tienen 16 m libres: con túnel');
  assert.ok(t.gradasBajas >= 4, `gradas bajas: ${t.gradasBajas}`);
  // Ninguna caja ni butaca decorativa cae sobre una butaca de verdad (su mapa con margen) ni dentro de la cancha.
  for (const c of [...t.solidas, ...t.brillo]) {
    const x0 = c.p[0] - c.s[0] / 2;
    const x1 = c.p[0] + c.s[0] / 2;
    const z0 = c.p[2] - c.s[2] / 2;
    const z1 = c.p[2] + c.s[2] / 2;
    const dentro =
      Math.abs(c.p[0]) - c.s[0] / 2 < 7.5 - 0.05 &&
      Math.abs(c.p[2]) - c.s[2] / 2 < MITAD_LARGO - 0.05;
    assert.ok(!dentro, `en la cancha ${JSON.stringify(c)}`);
    assert.ok(
      oc.libre(x0 + 0.01, z0 + 0.01, x1 - 0.01, z1 - 0.01),
      `sobre butacas ${JSON.stringify(c)}`
    );
  }
  for (const b of t.butacas)
    assert.ok(oc.libre(b.x - 0.2, b.z - 0.2, b.x + 0.2, b.z + 0.2), `butaca ${JSON.stringify(b)}`);
  // Butacas decorativas en bloques: ninguna dentro del carril del túnel y todas del lado de las cabeceras (aquí no hay lado libre).
  assert.ok(t.butacas.length >= 10, `butacas decorativas: ${t.butacas.length}`);
  for (const b of t.butacas) assert.ok(Math.abs(b.z) > 15, `butaca de lado ${JSON.stringify(b)}`);
  for (const b of t.butacas)
    assert.ok(Math.abs(b.x) > 2.9 || Math.abs(b.z) < 15, `en el túnel ${JSON.stringify(b)}`);
});
