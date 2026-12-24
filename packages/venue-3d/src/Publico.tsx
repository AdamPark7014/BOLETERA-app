'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { GENTE2, GENTE2_COLOR_URI } from './arte/gente2';
import { hashId } from './materiales';

/**
 * Público de las butacas YA VENDIDAS: recortes de personas vistas de espaldas que siempre dan la cara a la cámara (dos triángulos
 * cada una, una sola llamada de dibujo). Las butacas libres no llevan a nadie, así que siempre se distinguen y se pueden tocar (las personas no reciben toques).
 *
 * Los recortes son espectadores de espaldas HORNEADOS en Blender (28 personas, un atlas de color, bajo la luz de sala). Vista general:
 * se dibujan tal cual, con la luz de sala. Desde un asiento: las mismas personas, a contraluz suave (la espalda en penumbra, la coronilla y
 * los hombros con un resplandor ancho y tenue, sin contorno), las filas de adelante desenfocadas y sin colas de caballo (que de cerca se
 * leen como cuello largo). En el nivel ligero no se dibuja.
 */

const vertice = /* glsl */ `
  attribute vec4 aDato;
  attribute vec2 aDir;
  varying vec2 vUv;
  varying float vAlto;
  varying float vLuz;
  varying float vDist;
  varying float vFrente;
  uniform vec2 uCeldas;
  uniform float uTiempo;
  uniform float uSinCola;
  uniform float uBorroso;
  uniform float uMetro;
  uniform float uPie;
  uniform vec3 uEsc;
  varying float vEsc;
  varying float vMota;
  varying float vPelo;
  varying float vBaja;
  varying float vCU;
  // Celdas del atlas SIN cola de caballo (las otras 7 son 2, 5, 11, 14, 17, 23 y 26): sentado, de cerca, la cola cae como un cuello largo.
  const int SEGUROS[21] = int[21](0, 1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 15, 16, 18, 19, 20, 21, 22, 24, 25, 27);
  void main() {
    vec4 centro = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    if (uBorroso > 0.5) {
      // Sentado: las cabezas de las primeras filas que caen en la línea de visión hacia el escenario se corren a los lados, para que
      // no tapen a los músicos (la persona está en su butaca; es solo el recorte, que se desplaza hacia el pasillo).
      vec3 fw = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
      fw = normalize(fw + vec3(1e-5, 0.0, 0.0));
      vec2 rg = vec2(-fw.z, fw.x);
      vec2 rel = centro.xz - cameraPosition.xz;
      float adelante = dot(rel, fw.xz);
      float lado = dot(rel, rg);
      float banda = (1.0 + 0.3 * aDato.z) * uMetro * smoothstep(0.0, 1.2 * uMetro, adelante) * (1.0 - smoothstep(5.0 * uMetro, 9.0 * uMetro, adelante));
      if (abs(lado) < banda) {
        float cara = abs(lado) < 0.03 * uMetro ? (aDato.w > 0.5 ? 1.0 : -1.0) : sign(lado);
        centro.xz += rg * (cara * banda - lado);
      }
    }
    float alto = length(instanceMatrix[1].xyz);
    float ancho = length(instanceMatrix[0].xyz);
    vec3 der = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
    der = normalize(der + vec3(1e-5, 0.0, 0.0));
    // Una respiración muy leve: sin ella la fila entera parece una foto pegada.
    float vaiven = sin(uTiempo * 1.3 + aDato.z * 40.0) * 0.006 * position.y * alto;
    // De pie (pista): el recorte del busto se alarga hacia abajo (position.y < 0) con la ropa de su última fila de píxeles, y se afina.
    float baja = max(0.0, -position.y);
    float afina = 1.0 - 0.28 * min(1.0, baja / 0.6);
    vBaja = baja;
    // Pista: qué tan cerca del escenario está esta persona (1 pegada a la tarima, 0 al fondo): la luz del escenario solo llega a las primeras filas.
    vEsc = uEsc.z > 0.0 ? 1.0 - smoothstep(0.0, uEsc.z, length(centro.xz - uEsc.xy)) : 1.0;
    // Manchas de luz y de gente en el fondo de la pista (grupos más iluminados y otros en sombra), para que no sea una masa pareja.
    vMota = 0.5 + 0.5 * sin(centro.x / uMetro * 0.23 + 1.3) * sin(centro.z / uMetro * 0.19 + 0.7);
    vec3 p = centro.xyz + der * (position.x * ancho * afina + vaiven) + vec3(0.0, position.y * alto, 0.0);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float u = aDato.w > 0.5 ? 1.0 - uv.x : uv.x;
    float v = mix(aDato.y, 1.0, uv.y);
    if (uPie > 0.5) v = max(v, 0.03);
    float cel = aDato.x;
    if (uSinCola > 0.5) cel = float(SEGUROS[int(mod(cel, 21.0))]);
    float fila = floor(cel / uCeldas.x);
    vUv = vec2((cel + 0.02 + u * 0.96) / uCeldas.x - fila, (uCeldas.y - 1.0 - fila + v * 0.995) / uCeldas.y);
    vAlto = v;
    vCU = (cel + 0.5) / uCeldas.x - fila;
    vPelo = fract(aDato.z * 9.7 + 0.31);
    vLuz = 0.78 + 0.44 * aDato.z;
    vDist = -mv.z;
    // Los recortes son de espaldas: vistos desde el lado del escenario (de frente) se oscurecen a silueta para no mostrar la nuca como si fuera la cara.
    vec2 haciaCam = cameraPosition.xz - centro.xz;
    vFrente = dot(aDir, haciaCam / max(length(haciaCam), 1e-4));
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmento = /* glsl */ `
  uniform sampler2D uColor;
  uniform vec2 uCeldas;
  uniform vec3 uContorno;
  uniform float uSala;
  uniform float uBorroso;
  uniform float uFoco;
  uniform float uDescarte;
  uniform float uMetro;
  uniform float uPie;
  uniform vec3 uEsc;
  varying float vEsc;
  varying float vMota;
  varying vec2 vUv;
  varying float vAlto;
  varying float vLuz;
  varying float vDist;
  varying float vFrente;
  varying float vPelo;
  varying float vBaja;
  varying float vCU;
  // Color del pelo (lineal) según el azar de cada persona: más negros y castaños que claros, y algunas canas.
  vec3 colorPelo(float k) {
    if (k < 0.32) return vec3(0.016, 0.014, 0.014);
    if (k < 0.54) return vec3(0.040, 0.023, 0.014);
    if (k < 0.70) return vec3(0.085, 0.045, 0.022);
    if (k < 0.80) return vec3(0.17, 0.056, 0.024);
    if (k < 0.89) return vec3(0.30, 0.19, 0.075);
    if (k < 0.95) return vec3(0.25, 0.25, 0.26);
    return vec3(0.06, 0.035, 0.03);
  }
  // Pelo: en el atlas es casi todo negro con un brillo de plástico (se leían bolas negras). En la zona de la cabeza, lo oscuro y sin color
  // se repinta con el tono de pelo de cada persona y el brillo se comprime a un sombreado suave; el resto de brillos de la cabeza baja un poco.
  vec3 conPelo(vec3 base) {
    float lp = dot(base, vec3(0.299, 0.587, 0.114));
    float crom = max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);
    float cabeza = smoothstep(0.5, 0.62, vAlto);
    float esPelo = cabeza * (1.0 - smoothstep(0.04, 0.12, crom)) * (1.0 - smoothstep(0.34, 0.6, lp));
    float sombra = lp / (lp + 0.1);
    vec3 pelo = colorPelo(vPelo) * (0.5 + 1.1 * sombra);
    base = mix(base, pelo, esPelo);
    return base * mix(1.0, 0.82, cabeza * (1.0 - esPelo) * smoothstep(0.25, 0.5, lp));
  }
  void main() {
    float dM = vDist / max(uMetro, 1e-4);
    // Visto de frente (desde el lado del escenario) los recortes de espaldas se oscurecen a silueta: no deben enseñar la nuca como cara.
    float deFrente = smoothstep(0.05, 0.45, vFrente);
    if (uBorroso < 0.5) {
      // Vista general: ropa y piel de colores bajo la luz de sala; un poco más oscura hacia el fondo.
      // Quien queda casi pegado a la cámara (sala chica vista desde atrás) se veía como una cabeza enorme en una esquina: de 3.4 m hacia
      // acá se quita (un corte limpio; el tramado se veía como ruido en la gente de la primera fila).
      if (dM < 3.4) discard;
      vec4 t = texture2D(uColor, vUv);
      // Cuerpo de quien está de pie (debajo del busto): donde la última fila del recorte tiene huecos (entre brazo y torso) se toma el centro.
      if (vBaja > 0.001 && t.a < 0.5) t = texture2D(uColor, vec2(vCU, vUv.y));
      if (t.a < 0.5) discard;
      vec3 base = conPelo(t.rgb);
      float lp = dot(base, vec3(0.299, 0.587, 0.114));
      // Pista: el brillo de plástico del pelo en una multitud oscura se leía como puntitos blancos; se le pone tope.
      float cabezaPista = smoothstep(0.5, 0.62, vAlto) * step(0.5, uPie) * step(0.0, uEsc.z);
      float lh = dot(base, vec3(0.299, 0.587, 0.114));
      base *= mix(1.0, min(1.0, 0.24 / max(lh, 1e-3)), cabezaPista);
      float lej = mix(0.7, 1.0, 1.0 - smoothstep(14.0, 80.0, dM));
      vec3 c = base * lej * (0.66 + 1.05 * uSala) * (0.86 + 0.28 * (vLuz - 0.78) / 0.44);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      // De pie (pista): ropa más apagada y la luz del escenario solo en las primeras filas; hacia el fondo, penumbra.
      float pista = step(0.5, uPie) * step(0.0, uEsc.z);
      c = mix(vec3(l), c, mix(1.28, 0.72, pista));
      // La luz del escenario llega más lejos que el cuadrado de la cercanía (alcanza más filas) y el fondo se rompe en manchas.
      float luz = pow(vEsc, 0.7);
      c *= mix(1.0, mix(0.4, 2.0, luz * luz), pista);
      c *= mix(1.0, 0.68 + 0.64 * vMota, pista * (1.0 - luz));
      // El color del escenario baña las primeras filas (más fuerte cerca de la tarima) y se pierde hacia atrás.
      vec3 bano = mix(uContorno, vec3(1.0), 0.3);
      c = mix(c, c * (0.5 + 1.9 * bano), pista * pow(luz, 1.3) * 0.8);
      // Sentado en un concierto con pista: la gente de las gradas queda en la misma penumbra que la pista, más oscura mientras más lejos de la tarima.
      c *= mix(1.0, 0.16 + 0.84 * vEsc, (1.0 - step(0.5, uPie)) * step(0.001, uEsc.z));
      // Borde de color: la luz del escenario de frente recorta la coronilla y los hombros de quien está cerca de la tarima (solo el filo del recorte).
      {
        vec2 pxp = vec2(1.0) / vec2(910.0, 568.0);
        float vac = (1.0 - texture2D(uColor, vec2(vUv.x, vUv.y + 2.5 * pxp.y)).a) + (1.0 - texture2D(uColor, vec2(vUv.x, vUv.y + 5.0 * pxp.y)).a);
        float filo = clamp(vac * 0.5, 0.0, 1.0) * smoothstep(0.5, 0.8, vAlto);
        c += mix(uContorno, vec3(1.0), 0.15) * filo * pista * pow(vEsc, 1.5) * 0.6;
      }
      c *= mix(1.0, 0.4, deFrente);
      // De pie: la camisa baja hasta la cintura y de ahí hacia el piso, pantalón oscuro.
      float cintura = smoothstep(0.35, 0.75, vBaja);
      c = mix(c * mix(1.0, 0.8, smoothstep(0.0, 0.4, vBaja)), vec3(0.012, 0.016, 0.03) * (0.7 + uSala), cintura);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // Desde un asiento: las MISMAS personas de la vista general (ropa, volumen y pelo), vistas de espaldas a contraluz: la luz del escenario
    // viene de enfrente, así que la espalda queda en penumbra y un resplandor ancho y tenue les recorta la coronilla y los hombros
    // (sin contorno: no hay línea, solo luz que se funde). Las filas de adelante, desenfocadas.
    float kcel = 1.0 / uCeldas.x;
    float izq = vCU - 0.5 * kcel + 0.004;
    float der = vCU + 0.5 * kcel - 0.004;
    vec4 t = texture2D(uColor, vUv);
    float suave = 1.0 - smoothstep(uFoco * 0.2, uFoco, vDist);
    if (suave > 0.002) {
      // Desenfoque en espiral (12 muestras).
      float r = suave * 0.0075;
      vec4 acc = vec4(t.rgb * t.a, t.a);
      for (int i = 0; i < 12; i++) {
        float f = (float(i) + 0.5) / 12.0;
        float a = float(i) * 2.399963;
        vec2 o = vec2(cos(a) * 0.55, sin(a)) * (r * sqrt(f));
        vec4 s = textureLod(uColor, vec2(clamp(vUv.x + o.x, izq, der), vUv.y + o.y), 0.0);
        acc += vec4(s.rgb * s.a, s.a);
      }
      t = vec4(acc.rgb / max(acc.a, 1e-3), acc.a / 13.0);
    }
    // Las dos personas pegadas al ojo (las dos filas de enfrente) no se dibujan: tapan el escenario con una mancha y no es lo que se vende.
    if (vDist < uDescarte) discard;
    if (t.a < mix(0.5, 0.4, suave)) discard;
    vec3 base = conPelo(t.rgb);
    float lejania = mix(0.6, 1.0, 1.0 - smoothstep(10.0, 46.0, dM));
    // Luz de sala y rebote en la espalda: la coronilla y los hombros reciben más (luz de arriba) que la espalda baja.
    float arriba = smoothstep(0.3, 0.95, vAlto);
    vec3 c = base * (0.11 + 0.23 * uSala) * (0.75 + 0.75 * arriba) * lejania * (0.85 + 0.3 * (vLuz - 0.78) / 0.44);
    // Contraluz suave: se busca en el alfa del propio recorte cuánto vacío hay arriba y a los lados (a ~2, 5 y 7 píxeles del atlas).
    vec2 px = vec2(1.0) / vec2(910.0, 568.0);
    float vacioArriba = 0.0;
    float vacioLado = 0.0;
    for (int k = 1; k <= 3; k++) {
      float d = float(k) * 2.5;
      vacioArriba += 1.0 - texture2D(uColor, vec2(vUv.x, vUv.y + d * px.y)).a;
      vacioLado += 1.0 - texture2D(uColor, vec2(clamp(vUv.x - d * px.x, izq, der), vUv.y)).a;
      vacioLado += 1.0 - texture2D(uColor, vec2(clamp(vUv.x + d * px.x, izq, der), vUv.y)).a;
    }
    float borde = clamp(vacioArriba / 3.0 + 0.5 * vacioLado / 6.0, 0.0, 1.0) * t.a;
    vec3 tinte = mix(uContorno, vec3(1.0), 0.55);
    c += tinte * borde * (0.035 + 0.06 * (1.0 - suave)) * lejania * smoothstep(0.1, 0.4, vAlto);
    c *= mix(1.0, 0.42, deFrente);
    gl_FragColor = vec4(c, mix(1.0, smoothstep(0.4, 0.56, t.a), suave));
    #include <colorspace_fragment>
  }
`;

let _color: THREE.Texture | null = null;
function cargar(uri: string): THREE.Texture {
  const t = new THREE.TextureLoader().load(uri);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Solo se baja a la GPU el atlas de color: la vista general y sentado usan las mismas personas. */
function atlasGente(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  _color ??= cargar(GENTE2_COLOR_URI);
  return _color;
}

/** Altura (m, sobre el piso de la butaca) de la parte de abajo del recorte: del cojín al hombro no se ve, queda detrás del respaldo. */
const BASE_RECORTE = 0.74;
/** De pie: el busto empieza a 1.0 m del piso (media espalda) y el cuerpo baja de ahí hasta el piso (EXT_PIE sobra y queda bajo el piso). */
const BASE_PIE = 1.0;
const EXT_PIE = 1.7;
const _o = new THREE.Object3D();

export function Publico({
  butacas,
  m,
  contorno = '#4dadff',
  sala = 0.6,
  borroso = false,
  animar = true,
  pie = false,
  escenario = null,
}: {
  /** De pie (pista de un concierto): el recorte lleva el cuerpo hasta el piso y las «butacas» son puntos del piso (`py` = piso). */
  pie?: boolean;
  /** Concierto: dónde está la tarima (mundo) y hasta dónde llega su luz; la gente más lejos (de pie en la pista o sentada en las gradas) queda en penumbra. */
  escenario?: { x: number; z: number; r: number } | null;
  /** Las butacas vendidas (solo esas llevan a alguien). */
  butacas: LaidOutSeat[];
  /** Unidades del mundo por metro. */
  m: number;
  /** Color de la luz que viene del escenario. */
  contorno?: string;
  /** Qué tan prendida está la luz de la sala (0–1). */
  sala?: number;
  /** Sentado en una butaca: las cabezas de adelante se desenfocan. */
  borroso?: boolean;
  animar?: boolean;
}) {
  const malla = useRef<THREE.InstancedMesh>(null);
  const n = butacas.length;

  const geo = useMemo(() => {
    let g: THREE.BufferGeometry;
    if (pie) {
      // Tira de tres filas: el cuerpo (de y = −EXT a 0, con el color de la última fila del recorte) y el busto (de 0 a 1).
      g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [-0.5, -EXT_PIE, 0, 0.5, -EXT_PIE, 0, -0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0],
          3
        )
      );
      g.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1], 2)
      );
      g.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
    } else {
      g = new THREE.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
    }
    const datos = new Float32Array(Math.max(1, n) * 4);
    butacas.forEach((s, i) => {
      const h = hashId(s.id) >>> 0;
      datos[i * 4] = h % GENTE2.total;
      datos[i * 4 + 1] = 0;
      datos[i * 4 + 2] = ((h >>> 7) % 100) / 100;
      datos[i * 4 + 3] = (h >>> 15) & 1;
    });
    g.setAttribute('aDato', new THREE.InstancedBufferAttribute(datos, 4));
    const dir = new Float32Array(Math.max(1, n) * 2);
    butacas.forEach((s, i) => {
      dir[i * 2] = -Math.sin(s.rotY);
      dir[i * 2 + 1] = -Math.cos(s.rotY);
    });
    g.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 2));
    return g;
  }, [butacas, n, pie]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertice,
        fragmentShader: fragmento,
        transparent: true,
        uniforms: {
          uColor: { value: atlasGente() },
          uSinCola: { value: borroso ? 1 : 0 },
          uDescarte: { value: 1.9 * m },
          uCeldas: { value: new THREE.Vector2(GENTE2.columnas, GENTE2.filas) },
          uTiempo: { value: 0 },
          uContorno: { value: new THREE.Color(contorno) },
          uSala: { value: sala },
          uBorroso: { value: borroso ? 1 : 0 },
          uFoco: { value: 7.5 * m },
          uMetro: { value: m },
          uPie: { value: pie ? 1 : 0 },
          uEsc: {
            value: new THREE.Vector3(escenario?.x ?? 0, escenario?.z ?? 0, escenario?.r ?? 0),
          },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  useEffect(() => {
    material.uniforms.uContorno!.value.set(contorno);
    material.uniforms.uSala!.value = sala;
    material.uniforms.uBorroso!.value = borroso ? 1 : 0;
    material.uniforms.uSinCola!.value = borroso ? 1 : 0;
    material.uniforms.uColor!.value = atlasGente();
    material.uniforms.uFoco!.value = 7.5 * m;
    material.uniforms.uDescarte!.value = 1.9 * m;
    material.uniforms.uMetro!.value = m;
    material.uniforms.uPie!.value = pie ? 1 : 0;
    material.uniforms.uEsc!.value.set(escenario?.x ?? 0, escenario?.z ?? 0, escenario?.r ?? 0);
  }, [material, contorno, sala, borroso, m, pie, escenario]);
  useEffect(
    () => () => {
      material.dispose();
      geo.dispose();
    },
    [material, geo]
  );

  useLayoutEffect(() => {
    const mesh = malla.current;
    if (!mesh) return;
    mesh.count = n;
    butacas.forEach((s, i) => {
      const h = hashId(s.id) >>> 0;
      // Estatura de 0.95 a 1.07 veces la del modelo; el recorte va del hombro a la coronilla (0.64 x 0.70 m).
      const k = 0.95 + (((h >>> 3) % 100) / 100) * 0.12;
      // Un poco al frente del respaldo: de ahí para arriba se ve la persona y de ahí para abajo la tapa su butaca.
      const fx = pie ? 0 : -Math.sin(s.rotY) * 0.05 * m;
      const fz = pie ? 0 : -Math.cos(s.rotY) * 0.05 * m;
      _o.position.set(s.px + fx, s.py + (pie ? BASE_PIE : BASE_RECORTE) * m, s.pz + fz);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(GENTE2.ancho * k * m, GENTE2.alto * k * m, 1);
      _o.updateMatrix();
      mesh.setMatrixAt(i, _o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [butacas, n, m, geo, pie]);

  useFrame(({ clock }) => {
    if (animar) material.uniforms.uTiempo!.value = clock.elapsedTime;
  });

  if (n === 0) return null;
  return (
    <instancedMesh
      key={n}
      ref={malla}
      args={[geo, material, n]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}
