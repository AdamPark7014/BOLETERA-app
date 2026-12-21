'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { GENTE2, GENTE2_CERCA_URI, GENTE2_LEJOS_URI } from './arte/gente2';
import { hashId } from './materiales';

/**
 * Público de las butacas YA VENDIDAS: recortes de personas vistas de espaldas que siempre dan la cara a la cámara (dos triángulos
 * cada una, una sola llamada de dibujo). La luz del escenario les dibuja el contorno, como se ve una multitud desde atrás en un
 * concierto. Las butacas libres no llevan a nadie, así que siempre se distinguen y se pueden tocar (las personas no reciben toques).
 *
 * Los recortes son espectadores de espaldas HORNEADOS en Blender (28 personas, dos atlas: lejos y cerca) con la luz del Auditorio
 * Metropolitano: filo azul en el hombro y un lado del pelo, de distinta intensidad por persona, cuerpo casi en silueta. La luz ya está
 * en la textura; el sombreador solo la atenúa con la distancia y la tiñe con el color de los focos del escenario.
 * En el nivel ligero no se dibuja.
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
  void main() {
    vec4 centro = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float alto = length(instanceMatrix[1].xyz);
    float ancho = length(instanceMatrix[0].xyz);
    vec3 der = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
    der = normalize(der + vec3(1e-5, 0.0, 0.0));
    // Una respiración muy leve: sin ella la fila entera parece una foto pegada.
    float vaiven = sin(uTiempo * 1.3 + aDato.z * 40.0) * 0.006 * position.y * alto;
    vec3 p = centro.xyz + der * (position.x * ancho + vaiven) + vec3(0.0, position.y * alto, 0.0);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float u = aDato.w > 0.5 ? 1.0 - uv.x : uv.x;
    float v = mix(aDato.y, 1.0, uv.y);
    float fila = floor(aDato.x / uCeldas.x);
    vUv = vec2((aDato.x + 0.02 + u * 0.96) / uCeldas.x - fila, (uCeldas.y - 1.0 - fila + v * 0.995) / uCeldas.y);
    vAlto = v;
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
  uniform vec3 uContorno;
  uniform float uSala;
  uniform float uBorroso;
  uniform float uFoco;
  uniform float uMetro;
  varying vec2 vUv;
  varying float vAlto;
  varying float vLuz;
  varying float vDist;
  varying float vFrente;
  vec4 muestra(vec2 uv, float kc) {
    return mix(texture2D(uLejos, uv), texture2D(uCerca, uv), kc);
  }
  void main() {
    // Cerca del ojo (menos de ~7 m) se usa el atlas grande; lejos, el chico. En medio se mezclan para que no se vea el salto.
    float dM = vDist / max(uMetro, 1e-4);
    float kc = 1.0 - smoothstep(6.0, 9.0, dM);
    vec4 t = muestra(vUv, kc);
    // Cabezas de las filas de adelante, desenfocadas (solo sentado): entre más cerca del ojo, más suave.
    float suave = uBorroso * (1.0 - smoothstep(uFoco * 0.3, uFoco, vDist));
    if (suave > 0.002) {
      float r = suave * 0.0055;
      vec4 acc = vec4(t.rgb * t.a, t.a);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec4 s = mix(textureLod(uLejos, vUv + vec2(cos(a) * 0.55, sin(a)) * r, 0.0), textureLod(uCerca, vUv + vec2(cos(a) * 0.55, sin(a)) * r, 0.0), kc);
        acc += vec4(s.rgb * s.a, s.a);
      }
      t = vec4(acc.rgb / max(acc.a, 1e-3), acc.a / 9.0);
    }
    // Sentado, las dos personas pegadas al ojo (las dos filas de enfrente) no se dibujan: tapa el escenario con una mancha y no es lo que se vende.
    if (uBorroso > 0.5 && vDist < uFoco * 0.6) discard;
    if (t.a < mix(0.5, 0.4, suave)) discard;
    // La luz ya viene horneada. Lejos el filo se atenúa (un contorno parejo en toda la gente de lejos las vuelve fichas) y cada persona
    // recibe un poco más o menos luz (vLuz), y la sala más o menos prendida (uSala).
    float lejania = mix(0.5, 1.0, 1.0 - smoothstep(10.0, 46.0, dM));
    // Los focos del escenario tiñen el filo: el atlas es azul (#4b78ff), con otro color de contorno el filo cambia de tono.
    vec3 tinte = uContorno / vec3(0.294, 0.471, 1.0);
    vec3 c = t.rgb * mix(vec3(1.0), tinte, 0.85) * lejania * (0.62 + 0.9 * uSala) * (0.7 + 0.6 * (vLuz - 0.78) / 0.44);
    // Visto de frente (desde el lado del escenario) los recortes de espaldas se oscurecen a silueta: no deben enseñar la nuca como cara.
    c *= mix(1.0, 0.38, smoothstep(0.05, 0.45, vFrente));
    // Las filas cercanas (sentado): casi silueta, con el filo fino y tenue como en el render, no un resplandor azul parejo.
    c *= mix(1.0, 0.5, kc);
    gl_FragColor = vec4(c, mix(1.0, smoothstep(0.4, 0.56, t.a), suave));
    #include <colorspace_fragment>
  }
`;

const _texturas: { lejos: THREE.Texture | null; cerca: THREE.Texture | null } = { lejos: null, cerca: null };
function cargar(uri: string): THREE.Texture {
  const t = new THREE.TextureLoader().load(uri);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function texturasGente(): { lejos: THREE.Texture | null; cerca: THREE.Texture | null } {
  if (typeof document === 'undefined') return _texturas;
  _texturas.lejos ??= cargar(GENTE2_LEJOS_URI);
  _texturas.cerca ??= cargar(GENTE2_CERCA_URI);
  return _texturas;
}

/** Altura (m, sobre el piso de la butaca) de la parte de abajo del recorte: del cojín al hombro no se ve, queda detrás del respaldo. */
const BASE_RECORTE = 0.74;
const _o = new THREE.Object3D();

export function Publico({
  butacas,
  m,
  contorno = '#ffe0b8',
  sala = 0.6,
  borroso = false,
  animar = true,
}: {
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
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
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
  }, [butacas, n]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertice,
        fragmentShader: fragmento,
        transparent: true,
        uniforms: {
          uLejos: { value: texturasGente().lejos },
          uCerca: { value: texturasGente().cerca },
          uCeldas: { value: new THREE.Vector2(GENTE2.columnas, GENTE2.filas) },
          uTiempo: { value: 0 },
          uContorno: { value: new THREE.Color(contorno) },
          uSala: { value: sala },
          uBorroso: { value: borroso ? 1 : 0 },
          uFoco: { value: 3.2 * m },
          uMetro: { value: m },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  useEffect(() => {
    material.uniforms.uContorno!.value.set(contorno);
    material.uniforms.uSala!.value = sala;
    material.uniforms.uBorroso!.value = borroso ? 1 : 0;
    material.uniforms.uFoco!.value = 3.2 * m;
    material.uniforms.uMetro!.value = m;
  }, [material, contorno, sala, borroso, m]);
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
      const fx = -Math.sin(s.rotY) * 0.05 * m;
      const fz = -Math.cos(s.rotY) * 0.05 * m;
      _o.position.set(s.px + fx, s.py + BASE_RECORTE * m, s.pz + fz);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(GENTE2.ancho * k * m, GENTE2.alto * k * m, 1);
      _o.updateMatrix();
      mesh.setMatrixAt(i, _o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [butacas, n, m, geo]);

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
