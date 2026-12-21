'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { GENTE2, GENTE2_CERCA_URI, GENTE2_COLOR_URI, GENTE2_LEJOS_URI } from './arte/gente2';
import { hashId } from './materiales';

/**
 * Público de las butacas YA VENDIDAS: recortes de personas vistas de espaldas que siempre dan la cara a la cámara (dos triángulos
 * cada una, una sola llamada de dibujo). La luz del escenario les dibuja el contorno, como se ve una multitud desde atrás en un
 * concierto. Las butacas libres no llevan a nadie, así que siempre se distinguen y se pueden tocar (las personas no reciben toques).
 *
 * Los recortes son espectadores de espaldas HORNEADOS en Blender (28 personas, tres atlas):
 *  - vista general: `COLOR`, con ropa y piel de colores bajo la luz de sala, como se ve el público en una foto de la sala llena;
 *  - desde un asiento: `LEJOS` y `CERCA`, casi en silueta con un filo fino y cian en el hombro y un lado del pelo (la luz del
 *    escenario desde el frente), las filas de adelante desenfocadas y sin las colas de caballo (que de cerca se leen como cuello largo).
 * La luz ya está en la textura; el sombreador solo la atenúa con la distancia. En el nivel ligero no se dibuja.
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
  uniform sampler2D uLejos;
  uniform sampler2D uCerca;
  uniform sampler2D uColor;
  uniform vec3 uContorno;
  uniform float uSala;
  uniform float uBorroso;
  uniform float uFoco;
  uniform float uDescarte;
  uniform float uMetro;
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
  void main() {
    float dM = vDist / max(uMetro, 1e-4);
    // Visto de frente (desde el lado del escenario) los recortes de espaldas se oscurecen a silueta: no deben enseñar la nuca como cara.
    float deFrente = smoothstep(0.05, 0.45, vFrente);
    if (uBorroso < 0.5) {
      // Vista general: ropa y piel de colores bajo la luz de sala; un poco más oscura hacia el fondo.
      vec4 t = texture2D(uColor, vUv);
      // Cuerpo de quien está de pie (debajo del busto): donde la última fila del recorte tiene huecos (entre brazo y torso) se toma el centro.
      if (vBaja > 0.001 && t.a < 0.5) t = texture2D(uColor, vec2(vCU, vUv.y));
      if (t.a < 0.5) discard;
      // Pelo: en el atlas es casi todo negro con un brillo de plástico (se leían bolas negras). En la zona de la cabeza, lo oscuro y
      // sin color se repinta con el tono de pelo de cada persona y el brillo se comprime a un sombreado suave.
      vec3 base = t.rgb;
      float lp = dot(base, vec3(0.299, 0.587, 0.114));
      float crom = max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);
      float cabeza = smoothstep(0.5, 0.62, vAlto);
      float esPelo = cabeza * (1.0 - smoothstep(0.04, 0.12, crom)) * (1.0 - smoothstep(0.34, 0.6, lp));
      float sombra = lp / (lp + 0.1);
      vec3 pelo = colorPelo(vPelo) * (0.5 + 1.1 * sombra);
      base = mix(base, pelo, esPelo);
      // El resto de brillos de la cabeza (pelo castaño, nuca) también se bajan un poco.
      base *= mix(1.0, 0.82, cabeza * (1.0 - esPelo) * smoothstep(0.25, 0.5, lp));
      float lej = mix(0.7, 1.0, 1.0 - smoothstep(14.0, 80.0, dM));
      vec3 c = base * lej * (0.66 + 1.05 * uSala) * (0.86 + 0.28 * (vLuz - 0.78) / 0.44);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.28);
      c *= mix(1.0, 0.4, deFrente);
      // De pie: la camisa baja hasta la cintura y de ahí hacia el piso, pantalón oscuro.
      float cintura = smoothstep(0.35, 0.75, vBaja);
      c = mix(c * mix(1.0, 0.8, smoothstep(0.0, 0.4, vBaja)), vec3(0.012, 0.016, 0.03) * (0.7 + uSala), cintura);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // Desde un asiento: cerca del ojo (menos de ~7 m) se usa el atlas grande; lejos, el chico. En medio se mezclan para que no se vea el salto.
    float kc = 1.0 - smoothstep(6.0, 9.0, dM);
    vec4 t = mix(texture2D(uLejos, vUv), texture2D(uCerca, vUv), kc);
    // Cabezas de las filas de adelante, desenfocadas: entre más cerca del ojo, más suaves (y el filo se reparte y se apaga).
    float suave = 1.0 - smoothstep(uFoco * 0.2, uFoco, vDist);
    if (suave > 0.002) {
      // Desenfoque en espiral (12 muestras): de cerca solo se lee el atlas grande.
      float r = suave * 0.0062;
      vec4 acc = vec4(t.rgb * t.a, t.a);
      for (int i = 0; i < 12; i++) {
        float f = (float(i) + 0.5) / 12.0;
        float a = float(i) * 2.399963;
        vec2 o = vec2(cos(a) * 0.55, sin(a)) * (r * sqrt(f));
        vec4 s = kc > 0.999 ? textureLod(uCerca, vUv + o, 0.0) : mix(textureLod(uLejos, vUv + o, 0.0), textureLod(uCerca, vUv + o, 0.0), kc);
        acc += vec4(s.rgb * s.a, s.a);
      }
      t = vec4(acc.rgb / max(acc.a, 1e-3), acc.a / 13.0);
    }
    // Las dos personas pegadas al ojo (las dos filas de enfrente) no se dibujan: tapan el escenario con una mancha y no es lo que se vende.
    if (vDist < uDescarte) discard;
    if (t.a < mix(0.5, 0.4, suave)) discard;
    // El filo es un hilo cian y tenue: se unifica el tono (la ropa lo teñía de rosa o lila), se atenúa con la lejanía y con el desenfoque.
    float lejania = mix(0.55, 1.0, 1.0 - smoothstep(10.0, 46.0, dM));
    float luz = dot(t.rgb, vec3(0.3, 0.59, 0.11));
    vec3 tinte = uContorno / vec3(0.30, 0.68, 1.0);
    vec3 filo = luz * tinte * vec3(1.0, 1.0, 1.0);
    vec3 c = mix(t.rgb * tinte, filo * 1.15, 0.7) * lejania * (0.62 + 0.9 * uSala) * (0.7 + 0.6 * (vLuz - 0.78) / 0.44);
    // Solo el borde brillante: el resplandor ancho y flojo de la coronilla se apaga y queda el hilo.
    c *= mix(0.3, 1.0, smoothstep(0.06, 0.34, luz));
    c *= mix(1.0, 0.38, deFrente);
    // El filo nunca llega a blanco: se queda en el cian del hilo.
    c = min(c, uContorno * 0.8);
    // Las filas cercanas: más tenue todavía; y de la cintura del recorte hacia abajo (lo que solo asoma entre dos butacas) nada de filo.
    c *= mix(1.0, 0.55, kc) * (1.0 - 0.45 * suave);
    c *= smoothstep(0.1, 0.42, vAlto);
    // Cuerpo de las siluetas: un azul grafito apenas más claro que el fondo, para que se lean cabezas y hombros y no solo el filo
    // (de lejos un poco más claro; de cerca casi negro, con su filo).
    vec3 cuerpo = mix(vec3(0.026, 0.032, 0.052), vec3(0.007, 0.009, 0.016), kc) * (0.75 + 0.45 * uSala) * (1.0 - 0.45 * deFrente);
    c = max(c, cuerpo * smoothstep(0.02, 0.2, vAlto));
    gl_FragColor = vec4(c, mix(1.0, smoothstep(0.4, 0.56, t.a), suave));
    #include <colorspace_fragment>
  }
`;

const _texturas: {
  lejos: THREE.Texture | null;
  cerca: THREE.Texture | null;
  color: THREE.Texture | null;
} = {
  lejos: null,
  cerca: null,
  color: null,
};
function cargar(uri: string): THREE.Texture {
  const t = new THREE.TextureLoader().load(uri);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Solo se baja a la GPU lo que se usa: la vista general lleva el atlas de color; sentado, los dos de silueta. */
function texturasGente(sentado: boolean): {
  lejos: THREE.Texture | null;
  cerca: THREE.Texture | null;
  color: THREE.Texture | null;
} {
  if (typeof document === 'undefined') return { lejos: null, cerca: null, color: null };
  if (sentado) {
    _texturas.lejos ??= cargar(GENTE2_LEJOS_URI);
    _texturas.cerca ??= cargar(GENTE2_CERCA_URI);
    return { lejos: _texturas.lejos, cerca: _texturas.cerca, color: null };
  }
  _texturas.color ??= cargar(GENTE2_COLOR_URI);
  return { lejos: null, cerca: null, color: _texturas.color };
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
}: {
  /** De pie (pista de un concierto): el recorte lleva el cuerpo hasta el piso y las «butacas» son puntos del piso (`py` = piso). */
  pie?: boolean;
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
          uLejos: { value: texturasGente(borroso).lejos },
          uCerca: { value: texturasGente(borroso).cerca },
          uColor: { value: texturasGente(borroso).color },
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
    const tx = texturasGente(borroso);
    material.uniforms.uLejos!.value = tx.lejos;
    material.uniforms.uCerca!.value = tx.cerca;
    material.uniforms.uColor!.value = tx.color;
    material.uniforms.uFoco!.value = 7.5 * m;
    material.uniforms.uDescarte!.value = 1.9 * m;
    material.uniforms.uMetro!.value = m;
    material.uniforms.uPie!.value = pie ? 1 : 0;
  }, [material, contorno, sala, borroso, m, pie]);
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
