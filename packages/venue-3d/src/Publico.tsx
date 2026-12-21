'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { GENTE, GENTE_URI } from './arte/gente';
import { hashId } from './materiales';

/**
 * Público de las butacas YA VENDIDAS: recortes de personas vistas de espaldas que siempre dan la cara a la cámara (dos triángulos
 * cada una, una sola llamada de dibujo). La luz del escenario les dibuja el contorno, como se ve una multitud desde atrás en un
 * concierto. Las butacas libres no llevan a nadie, así que siempre se distinguen y se pueden tocar (las personas no reciben toques).
 *
 * Idea y recortes del público de ExperienceBT (`venue-stage/Publico.tsx`), adaptados a las butacas ya colocadas del visor.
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
  uniform sampler2D uGente;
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
  void main() {
    // Derivadas antes de cualquier salto (blur, discard): así están definidas en todo el bloque de píxeles.
    float px = max(length(vec2(dFdx(vUv.y), dFdy(vUv.y))), 0.0003) * 1.1;
    vec4 t = texture2D(uGente, vUv);
    // Cabezas de las filas de adelante, desenfocadas (solo sentado): entre más cerca del ojo, más suave.
    float suave = uBorroso * (1.0 - smoothstep(uFoco * 0.3, uFoco, vDist));
    if (suave > 0.002) {
      float r = suave * 0.0055;
      vec4 acc = vec4(t.rgb * t.a, t.a);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec4 s = textureLod(uGente, vUv + vec2(cos(a) * 0.55, sin(a)) * r, 0.0);
        acc += vec4(s.rgb * s.a, s.a);
      }
      t = vec4(acc.rgb / max(acc.a, 1e-3), acc.a / 9.0);
    }
    // Sentado, las dos personas pegadas al ojo (las dos filas de enfrente) no se dibujan: tapa el escenario con una mancha y no es lo que se vende.
    if (uBorroso > 0.5 && vDist < uFoco * 0.6) discard;
    if (t.a < mix(0.52, 0.4, suave)) discard;
    // Orilla iluminada: donde arriba o a los lados ya no hay persona, pega la luz del escenario.
    // El filo mide lo mismo en pantalla (≈ 1.6 px) de lejos y de cerca: una línea fina, no un halo que crece con la cabeza.
    float arriba = 1.0 - texture2D(uGente, vUv + vec2(0.0, px)).a;
    float lado = 1.0 - min(texture2D(uGente, vUv + vec2(px * 0.8, 0.0)).a, texture2D(uGente, vUv - vec2(px * 0.8, 0.0)).a);
    // El filo es de arriba (cabeza y hombros recibiendo la luz que pasa por encima de la fila de adelante), casi nada de los lados, y se
    // apaga con la distancia: un contorno parejo en toda la gente de lejos las vuelve fichas.
    float dM = vDist / max(uMetro, 1e-4);
    float cercania = 1.0 - smoothstep(10.0, 46.0, dM);
    float orilla = clamp(arriba * 0.95 + lado * 0.1, 0.0, 1.0) * smoothstep(0.35, 0.75, vAlto) * (1.0 - suave) * mix(0.22, 1.0, cercania) * (0.6 + 0.8 * (vLuz - 0.78) / 0.44);
    // Cuello y hombros en sombra (la piel clara del cuello no debe brillar), y las cabezas cercanas en penumbra.
    float caida = mix(0.12, 1.0, smoothstep(0.42, 0.8, vAlto));
    float penumbra = mix(0.5, 1.0, smoothstep(2.0, 12.0, dM));
    // Contraluz: la luz viene del escenario, de frente a la gente, así que de espaldas casi son silueta (la ropa apenas se distingue)
    // y solo el filo de cabeza y hombros recibe luz. Sin relleno claro: el halo del recorte era el relleno.
    float borde = 1.0 - smoothstep(0.62, 0.97, t.a);
    vec3 cuerpo = t.rgb * 0.5 * uSala * vLuz * caida * penumbra * (1.0 - 0.75 * borde);
    vec3 filo = uContorno * orilla * 0.6;
    vec3 c = cuerpo + filo;
    c *= mix(1.0, 0.38, smoothstep(0.05, 0.45, vFrente));
    gl_FragColor = vec4(c, mix(1.0, smoothstep(0.4, 0.56, t.a), suave));
    #include <colorspace_fragment>
  }
`;

let _textura: THREE.Texture | null = null;
function texturaGente(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (_textura) return _textura;
  const t = new THREE.TextureLoader().load(GENTE_URI);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _textura = t;
  return t;
}

/** Recortes del atlas con los brazos abajo (los demás saludan con la mano o levantan los brazos y no van en la sala). */
const SIN_BRAZOS = [0, 1, 2, 3, 4, 5, 6, 12, 13, 14, 15, 16, 17] as const;

/** Parte baja del recorte que tapa la butaca: de las caderas para abajo no se ve (queda detrás del cojín y las rodillas). */
const CORTE_SENTADA = 0.4;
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
      datos[i * 4] = SIN_BRAZOS[h % SIN_BRAZOS.length]!;
      datos[i * 4 + 1] = CORTE_SENTADA;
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
          uGente: { value: texturaGente() },
          uCeldas: { value: new THREE.Vector2(GENTE.columnas, GENTE.filas) },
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
      // Estatura de 1.55 a 1.80 m; el recorte es de la figura entera aunque solo se ve de las caderas hacia arriba.
      const alto = (1.55 + (((h >>> 3) % 100) / 100) * 0.25) * m;
      const celda = (alto / GENTE.alto) * (1 - CORTE_SENTADA);
      // Un poco al frente del respaldo, con las caderas a la altura del cojín.
      const fx = -Math.sin(s.rotY) * 0.05 * m;
      const fz = -Math.cos(s.rotY) * 0.05 * m;
      _o.position.set(s.px + fx, s.py + 0.42 * m, s.pz + fz);
      _o.rotation.set(0, 0, 0);
      _o.scale.set((alto / GENTE.alto) * GENTE.ancho, celda, 1);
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
