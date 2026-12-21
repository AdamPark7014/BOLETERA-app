// Pruebas de los mandos nuevos del visor (puente 1.2), sin navegador: node --test apps/mobile-native/visor3d/pruebas/
// La cámara, el tema de la escena y el apagado de zonas son matemática pura (`packages/venue-3d/src/sceneControl.ts`) y armado de
// datos (`src/escena.ts`, `src/datos.ts`): el mismo código corre en Android y en iPhone. Lo que se ve de verdad lo prueba `mandos.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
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
    control: join(raiz, 'packages/venue-3d/src/sceneControl.ts'),
    escena: join(aqui, '../src/escena.ts'),
    datosMandos: join(aqui, '../src/datos.ts'),
  },
  outdir: salida,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outExtension: { '.js': '.mjs' },
  nodePaths: [join(raiz, 'packages/venue-3d/node_modules')],
  logLevel: 'error',
});
const importar = (n) => import(pathToFileURL(join(salida, `${n}.mjs`)).href);
const C = await importar('control');
const { escenaDesdeValores, ocultarDesdeValores } = await importar('escena');
const { preparar, asientosDeZona, zonaDeAsiento } = await importar('datosMandos');
const demo = JSON.parse(readFileSync(join(aqui, '../demo/demo-recinto.json'), 'utf8'));

const DEG = Math.PI / 180;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// ───────────── cámara ─────────────

/** Una zona de 6 filas × 10 butacas a 20 m del escenario, sobre el eje z. */
function zona(x0, z0, filas = 6, columnas = 10, paso = 0.5) {
  const pts = [];
  for (let f = 0; f < filas; f++)
    for (let c = 0; c < columnas; c++)
      pts.push({ x: x0 + c * paso, y: 1 + f * 0.3, z: z0 + f * paso });
  return pts;
}
const ESCENARIO = { x: 0, z: -20 };

test('zoneFrame mira al centro de la zona, del lado del escenario y desde arriba', () => {
  const pts = zona(-2.25, 10);
  const p = C.zoneFrame(pts, { stage: ESCENARIO, aspect: 1, fov: 40 });
  assert.ok(p);
  const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
  const cz = pts.reduce((s, q) => s + q.z, 0) / pts.length;
  assert.ok(
    Math.abs(p.lookAt.x - cx) < 1e-9 && Math.abs(p.lookAt.z - cz) < 1e-9,
    'mira al centro de la zona'
  );
  assert.ok(p.eye.z < cz, 'el ojo está del lado del escenario (z menor)');
  assert.ok(p.eye.y > p.lookAt.y, 'el ojo está más alto que lo que mira');
  assert.equal(p.look, 'orbit');
  assert.equal(p.fov, 40);
  // Elevación de unos 38°.
  const elev =
    Math.atan2(p.eye.y - p.lookAt.y, Math.hypot(p.eye.x - p.lookAt.x, p.eye.z - p.lookAt.z)) / DEG;
  assert.ok(Math.abs(elev - 38) < 6, `elevación ${elev}`);
});

test('zoneFrame se aleja más con un cuadro angosto (teléfono) que con uno ancho (laptop)', () => {
  const pts = zona(-4, 10, 8, 20, 1);
  const telefono = C.zoneFrame(pts, { stage: ESCENARIO, aspect: 0.46, fov: 40, span: 200 });
  const laptop = C.zoneFrame(pts, { stage: ESCENARIO, aspect: 1.78, fov: 40, span: 200 });
  assert.ok(dist(telefono.eye, telefono.lookAt) > dist(laptop.eye, laptop.lookAt) * 1.5);
});

test('zoneFrame: una zona más grande pide más distancia, y nunca pasa del tope del recinto', () => {
  const chica = C.zoneFrame(zona(0, 10, 3, 5, 0.5), {
    stage: ESCENARIO,
    aspect: 1,
    fov: 40,
    span: 60,
  });
  const grande = C.zoneFrame(zona(0, 10, 10, 30, 1), {
    stage: ESCENARIO,
    aspect: 1,
    fov: 40,
    span: 60,
  });
  assert.ok(dist(grande.eye, grande.lookAt) > dist(chica.eye, chica.lookAt));
  const enorme = C.zoneFrame(zona(0, 10, 50, 200, 3), {
    stage: ESCENARIO,
    aspect: 0.4,
    fov: 40,
    span: 60,
  });
  assert.ok(dist(enorme.eye, enorme.lookAt) <= 60 * 1.6 + 1e-6, 'tope = 1.6 veces el lado mayor');
});

test('zoneFrame ignora una butaca suelta lejana (usa el 95 % más cercano)', () => {
  const pts = zona(0, 10, 6, 20, 0.5);
  const sola = [...pts, { x: 400, y: 1, z: 400 }];
  const a = C.zoneFrame(pts, { stage: ESCENARIO, aspect: 1, fov: 40, span: 100 });
  const b = C.zoneFrame(sola, { stage: ESCENARIO, aspect: 1, fov: 40, span: 100 });
  assert.ok(dist(a.eye, b.eye) < 15, 'la butaca suelta no manda la cámara a otro lado');
});

test('zoneFrame cenital queda casi vertical y con el escenario hacia arriba del cuadro', () => {
  const pts = zona(-2.25, 10);
  const p = C.zoneFrame(pts, { stage: ESCENARIO, aspect: 1, fov: 40, angle: 'top' });
  const elev =
    Math.atan2(p.eye.y - p.lookAt.y, Math.hypot(p.eye.x - p.lookAt.x, p.eye.z - p.lookAt.z)) / DEG;
  assert.ok(elev > 80, `elevación ${elev}`);
  // El ojo se corre al lado contrario del escenario: «arriba del cuadro» es hacia el escenario.
  assert.ok(p.eye.z > p.lookAt.z);
});

test('zoneFrame sin asientos no inventa una cámara; con la zona sobre el escenario no se descontrola', () => {
  assert.equal(C.zoneFrame([], { stage: ESCENARIO, aspect: 1, fov: 40 }), null);
  const encima = C.zoneFrame(
    [
      { x: 0, y: 0, z: -20 },
      { x: 1, y: 0, z: -20 },
    ],
    { stage: ESCENARIO, aspect: 1, fov: 40 }
  );
  assert.ok(Object.values(encima.eye).every(Number.isFinite));
});

test('seatFrame mira al asiento desde el lado del escenario, a ~5 m y 30°', () => {
  const asiento = { x: 3, y: 4, z: 15 };
  const p = C.seatFrame(asiento, { stage: ESCENARIO, seatSize: 0.3 });
  assert.ok(Math.abs(dist(p.eye, p.lookAt) - 5.4) < 0.5, `distancia ${dist(p.eye, p.lookAt)}`);
  assert.ok(p.eye.z < asiento.z && p.eye.y > asiento.y);
  assert.equal(p.look, 'orbit');
  // Un recinto con butacas más chicas se acerca proporcionalmente.
  const chico = C.seatFrame(asiento, { stage: ESCENARIO, seatSize: 0.1 });
  assert.ok(dist(chico.eye, chico.lookAt) < dist(p.eye, p.lookAt) / 2);
});

test('liftPose sube el motivo en el cuadro sin mover el ojo; 0 no hace nada; mirar recto abajo no se rompe', () => {
  const p = C.zoneFrame(zona(0, 10), { stage: ESCENARIO, aspect: 1, fov: 40 });
  assert.equal(C.liftPose(p, 0), p);
  const l = C.liftPose(p, 0.2);
  assert.deepEqual(l.eye, p.eye);
  assert.ok(l.lookAt.y < p.lookAt.y, 'apunta más abajo para que el motivo suba en el cuadro');
  const abajo = {
    eye: { x: 0, y: 10, z: 0 },
    lookAt: { x: 0, y: 0, z: 0 },
    fov: 40,
    look: 'orbit',
  };
  assert.deepEqual(C.liftPose(abajo, 0.3), abajo);
  // Tope de 0.4.
  assert.deepEqual(C.liftPose(p, 9), C.liftPose(p, 0.4));
});

test('nearestOnScreen elige el punto más cercano al dedo dentro del radio y salta lo que está detrás de la cámara', () => {
  const xs = [10, 100, 102, 300];
  const ys = [10, 100, 100, 300];
  assert.equal(C.nearestOnScreen(xs, ys, [1, 1, 1, 1], 101, 100, 36), 1);
  assert.equal(
    C.nearestOnScreen(xs, ys, [1, 0, 1, 1], 101, 100, 36),
    2,
    'salta el que no es visible'
  );
  assert.equal(
    C.nearestOnScreen(xs, ys, [1, 1, 1, 1], 200, 200, 36),
    -1,
    'fuera del radio no hay nada'
  );
  assert.equal(C.nearestOnScreen([], [], [], 0, 0, 36), -1);
});

test('nearHoopSide cambia de aro con la cámara y no parpadea en la línea de medio campo', () => {
  assert.equal(C.nearHoopSide(-8, 0), -1);
  assert.equal(C.nearHoopSide(8, 0), 1);
  assert.equal(C.nearHoopSide(0.2, -1), -1, 'en medio campo se queda el de antes');
  assert.equal(C.nearHoopSide(-0.2, 1), 1);
  assert.equal(C.nearHoopSide(0.2, 0), 1, 'sin lado previo, decide el signo');
  assert.equal(C.nearHoopSide(0.7, -1), 1, 'fuera de la banda manda la cámara');
});

// ───────────── tema de la escena ─────────────

test('la escena de noche trae los números que antes estaban escritos en la escena', () => {
  const n = C.SCENE_THEME_NIGHT;
  assert.equal(n.background, '#0a0a0d');
  assert.deepEqual(n.fog, { color: '#0d0c11', near: 26, far: 70 });
  assert.equal(n.light.ambient, 0.78);
  assert.equal(n.light.ambientSeat, 1.08);
  assert.deepEqual(n.light.sun, { color: '#ffe9cc', intensity: 1.9, shadows: true });
  assert.deepEqual(n.light.fill, { color: '#9fb4ff', intensity: 0.65 });
  assert.deepEqual(n.light.hemisphere, {
    sky: '#fff4e0',
    ground: '#16151a',
    groundSeat: '#2a2730',
    intensity: 0.85,
    intensitySeat: 1.2,
  });
  assert.equal(n.light.houseLights, true);
  assert.equal(n.materials.floor, '#18171b');
  assert.equal(n.materials.wall, '#9a96a0');
  assert.equal(n.materials.roof, true);
  assert.equal(n.materials.taken, '#4a4a50');
  assert.equal(n.materials.selected, '#C6A56D');
  assert.equal(n.materials.zoneTone, 'night');
  assert.deepEqual(n.effects, { bloom: true, vignette: true, ao: true, filmicTone: true });
});

test('escenaDesdeValores: «noche», «papel», nada o basura', () => {
  assert.deepEqual(escenaDesdeValores('noche'), C.SCENE_THEME_NIGHT);
  assert.deepEqual(escenaDesdeValores('papel'), C.SCENE_THEME_PAPER);
  assert.deepEqual(escenaDesdeValores(undefined), C.SCENE_THEME_NIGHT);
  assert.deepEqual(escenaDesdeValores(42), C.SCENE_THEME_NIGHT);
  assert.deepEqual(escenaDesdeValores({}), C.SCENE_THEME_NIGHT);
});

test('la escena clara es clara de verdad: fondo papel, sin muro ni techo, tonos de zona respetados, sin brillo ni tono fílmico', () => {
  const p = C.SCENE_THEME_PAPER;
  assert.equal(p.background, '#F6F3EC');
  assert.equal(p.fog.color, p.background, 'la niebla se funde con el papel');
  assert.equal(p.materials.wall, null);
  assert.equal(p.materials.roof, false);
  assert.equal(p.materials.zoneTone, 'pure');
  assert.equal(p.materials.dimTo, p.background, 'lo apagado se funde hacia el papel');
  assert.equal(p.effects.bloom, false);
  assert.equal(p.effects.filmicTone, false);
  assert.equal(p.light.houseLights, false);
  const lum = (h) =>
    [1, 3, 5]
      .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  assert.ok(lum(p.background) > 0.9 && lum(C.SCENE_THEME_NIGHT.background) < 0.1);
});

test('escenaDesdeValores: valores sueltos sobre la base, con nombres en español', () => {
  const t = escenaDesdeValores({
    base: 'papel',
    fondo: '#102030',
    niebla: null,
    luz: {
      ambiente: 1.5,
      sol: { color: '#ffffff', intensidad: 3, sombra: false },
      hemisferio: { cielo: '#aabbcc' },
      focosDeSala: true,
    },
    materiales: { piso: null, muro: '#808080', ocupado: '#999999', tonoZonas: 'sobrio' },
    efectos: { brillo: true },
  });
  assert.equal(t.background, '#102030');
  assert.equal(t.fog, null);
  assert.equal(t.light.ambient, 1.5);
  assert.equal(
    t.light.ambientSeat,
    C.SCENE_THEME_PAPER.light.ambientSeat,
    'lo que no se dice queda como la base'
  );
  assert.deepEqual(t.light.sun, { color: '#ffffff', intensity: 3, shadows: false });
  assert.equal(t.light.hemisphere.sky, '#aabbcc');
  assert.equal(t.light.hemisphere.ground, C.SCENE_THEME_PAPER.light.hemisphere.ground);
  assert.equal(t.light.houseLights, true);
  assert.equal(t.materials.floor, null);
  assert.equal(t.materials.wall, '#808080');
  assert.equal(t.materials.taken, '#999999');
  assert.equal(t.materials.zoneTone, 'night');
  assert.equal(t.effects.bloom, true);
  assert.equal(t.effects.vignette, false);
});

test('escenaDesdeValores: un valor inválido se cambia por el de la base, nunca rompe', () => {
  const t = escenaDesdeValores({
    fondo: 'rojo',
    niebla: { color: 'azul', cerca: -4, lejos: 2 },
    luz: {
      ambiente: -3,
      sol: { intensidad: 9999, color: '#12' },
      relleno: { intensidad: Number.NaN },
    },
    materiales: { ocupado: 7, tonoZonas: 'raro' },
    efectos: { brillo: 'sí' },
  });
  const n = C.SCENE_THEME_NIGHT;
  assert.equal(t.background, n.background);
  assert.equal(t.fog.color, n.fog.color);
  assert.ok(t.fog.near >= 0 && t.fog.far > t.fog.near);
  assert.equal(t.light.ambient, 0, 'un número fuera de rango se recorta');
  assert.equal(t.light.sun.intensity, 20);
  assert.equal(t.light.sun.color, n.light.sun.color);
  assert.equal(t.light.fill.intensity, n.light.fill.intensity);
  assert.equal(t.materials.taken, n.materials.taken);
  assert.equal(t.materials.zoneTone, 'night');
  assert.equal(t.effects.bloom, true);
});

test('mixHex mezcla colores y recorta t', () => {
  assert.equal(C.mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(C.mixHex('#102030', '#ffffff', 0), '#102030');
  assert.equal(C.mixHex('#102030', '#ffffff', 5), '#ffffff');
});

test('ocultarDesdeValores: lo que no se nombra se muestra', () => {
  assert.deepEqual(ocultarDesdeValores({ mastil: true }), {
    mast: true,
    scoreboard: false,
    nearHoop: false,
  });
  assert.deepEqual(ocultarDesdeValores({ marcador: true, aroCercano: true }), {
    mast: false,
    scoreboard: true,
    nearHoop: true,
  });
  assert.deepEqual(ocultarDesdeValores({}), { mast: false, scoreboard: false, nearHoop: false });
  assert.deepEqual(ocultarDesdeValores(null), { mast: false, scoreboard: false, nearHoop: false });
  assert.deepEqual(
    ocultarDesdeValores({ mastil: 'sí' }),
    { mast: false, scoreboard: false, nearHoop: false },
    'solo `true` oculta'
  );
});

// ───────────── zonas ─────────────

const datos = { ...demo, tema: 'noche' };
const p = preparar(datos, 'oro', null);

test('asientosDeZona resuelve la zona por id de oferta, por zone, por slug y por nombre, sin importar mayúsculas', () => {
  const oferta = datos.zonasPrecio.find((z) => z.zona === 'luneta-central');
  const porOferta = asientosDeZona(p, oferta.id);
  assert.ok(
    porOferta && porOferta.asientoIds.length === 194,
    `luneta central: ${porOferta?.asientoIds.length}`
  );
  assert.deepEqual(asientosDeZona(p, 'LUNETA-CENTRAL')?.asientoIds, porOferta.asientoIds);
  assert.deepEqual(asientosDeZona(p, 'Luneta Central')?.asientoIds, porOferta.asientoIds);
  assert.deepEqual(asientosDeZona(p, oferta.id.toUpperCase())?.asientoIds, porOferta.asientoIds);
  assert.equal(asientosDeZona(p, 'no-existe'), null);
  assert.equal(asientosDeZona(p, ''), null);
});

test('las zonas no se pisan: cada asiento es de una sola zona y todas juntas son todos los asientos', () => {
  const vistos = new Set();
  let total = 0;
  for (const o of datos.zonasPrecio) {
    const z = asientosDeZona(p, o.id);
    assert.ok(z, `zona ${o.zona}`);
    for (const id of z.asientoIds) {
      assert.ok(!vistos.has(id), `${id} está en dos zonas`);
      vistos.add(id);
    }
    total += z.asientoIds.length;
  }
  assert.equal(total, p.asientos.length);
});

test('zonaDeAsiento da el id de la oferta, su nombre, su precio y los lugares libres', () => {
  const oferta = datos.zonasPrecio.find((z) => z.zona === 'luneta-central');
  const ids = asientosDeZona(p, oferta.id).asientoIds;
  const z = zonaDeAsiento(p, ids[7], datos.zonasPrecio);
  assert.equal(z.id, oferta.id);
  assert.equal(z.nombre, oferta.nombre);
  assert.equal(z.precio, oferta.precio);
  const libres = ids.filter((id) => p.info.get(id).estado === 'available').length;
  assert.equal(z.libres, libres);
  assert.ok(z.libres > 0);
  // El id que se avisa sirve tal cual para enfocar la zona y para mandarle la cámara.
  assert.deepEqual(asientosDeZona(p, z.id).asientoIds, ids);
  assert.equal(zonaDeAsiento(p, 'no-existe', datos.zonasPrecio), null);
});

test('zonaDeAsiento sin ofertas usa el nombre de la sección', () => {
  const sinOfertas = preparar({ seatMap: demo.seatMap, tema: 'noche' }, 'oro', null);
  const id = sinOfertas.asientos[0].id;
  const z = zonaDeAsiento(sinOfertas, id, []);
  assert.ok(z.nombre.length > 0);
  assert.equal(z.precio, null);
});
