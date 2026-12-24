'use client';

import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Figura } from './arte/musicos';

// Las mallas (~270 KB) se piden aparte: el escenario se pinta primero y los músicos aparecen al llegar.
export type NombreMusico = 'cantante' | 'guitarrista' | 'bajista' | 'piano';
type Mallas = Record<NombreMusico, Figura>;
let _mallas: Promise<Mallas> | null = null;
const cargarMallas = () => (_mallas ??= import('./arte/musicos').then((m) => m.MUSICOS));

export interface LugarMusico {
  nombre: NombreMusico;
  /** Metros en el espacio del escenario: x a los lados, z del fondo (−Dm/2) al frente. */
  x: number;
  z: number;
  giro: number;
}

/** Quién toca y dónde: el cantante al centro y al frente. En una arena (tarima ancha y sin telón) no va el piano. */
export function lugaresMusicos(Wm: number, Dm: number, arena: boolean): LugarMusico[] {
  const z = (f: number) => -Dm / 2 + f * Dm;
  const x = (f: number) => f * (Wm / 2);
  const banda: LugarMusico[] = [
    { nombre: 'cantante', x: 0, z: z(0.72), giro: 0 },
    { nombre: 'guitarrista', x: x(arena ? -0.3 : -0.36), z: z(0.5), giro: 0.28 },
    { nombre: 'bajista', x: x(arena ? 0.3 : 0.26), z: z(0.4), giro: -0.22 },
  ];
  if (!arena) banda.push({ nombre: 'piano', x: x(0.56), z: z(0.56), giro: -0.12 });
  return banda;
}

const bytes = (b64: string) => {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

/** Todos en una sola geometría (una llamada de dibujo). */
function unir(lugares: LugarMusico[], H: number, MUSICOS: Mallas): THREE.BufferGeometry {
  const figuras: Figura[] = lugares.map((l) => MUSICOS[l.nombre]);
  const nv = figuras.reduce((a, f) => a + f.v, 0);
  const nt = figuras.reduce((a, f) => a + f.t, 0);
  const pos = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(nt * 3) : new Uint16Array(nt * 3);
  const lineal = new Float32Array(256);
  const c = new THREE.Color();
  for (let i = 0; i < 256; i++) lineal[i] = c.setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r;
  let v0 = 0;
  let i0 = 0;
  lugares.forEach((l, k) => {
    const f = figuras[k]!;
    const p = new Int16Array(bytes(f.pos).buffer);
    const rgb = bytes(f.col);
    const tri = new Uint16Array(bytes(f.idx).buffer);
    const co = Math.cos(l.giro);
    const se = Math.sin(l.giro);
    for (let i = 0; i < f.v; i++) {
      const x = p[i * 3]! / 1000;
      const y = p[i * 3 + 1]! / 1000;
      const z = p[i * 3 + 2]! / 1000;
      const o = (v0 + i) * 3;
      pos[o] = l.x + x * co + z * se;
      pos[o + 1] = H + 0.004 + y;
      pos[o + 2] = l.z - x * se + z * co;
      col[o] = lineal[rgb[i * 3]!]!;
      col[o + 1] = lineal[rgb[i * 3 + 1]!]!;
      col[o + 2] = lineal[rgb[i * 3 + 2]!]!;
    }
    for (let i = 0; i < tri.length; i++) idx[i0 + i] = v0 + tri[i]!;
    v0 += f.v;
    i0 += tri.length;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const color = new THREE.BufferAttribute(col, 3);
  g.setAttribute('color', color);
  g.setAttribute('aColor', color);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// Reflejo en el piso pulido: la misma malla, espejada y aplastada sobre el piso a lo largo de la mirada.
const vertexReflejo = /* glsl */ `
  attribute vec3 aColor;
  uniform float uPiso;
  uniform float uMetro;
  varying vec3 vColor;
  varying vec3 vLocal;
  varying float vAlto;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vAlto = (w.y - uPiso) / uMetro;
    vec3 espejo = vec3(w.x, 2.0 * uPiso - w.y, w.z);
    float t = clamp((uPiso - cameraPosition.y) / (espejo.y - cameraPosition.y), 0.0, 1.0);
    vec3 q = cameraPosition + (espejo - cameraPosition) * t;
    q.y = uPiso + 0.014 * uMetro;
    vLocal = (inverse(modelMatrix) * vec4(q, 1.0)).xyz;
    vColor = aColor;
    gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
  }
`;
const fragmentReflejo = /* glsl */ `
  uniform vec2 uMedio;
  varying vec3 vColor;
  varying vec3 vLocal;
  varying float vAlto;
  void main() {
    if (abs(vLocal.x) > uMedio.x || abs(vLocal.z) > uMedio.y) discard;
    // Mezcla normal, no aditiva: las piernas oscuras también se reflejan y la camisa no queda suelta.
    float a = 0.42 * exp(-max(vAlto, 0.0) * 0.75);
    gl_FragColor = vec4(vColor, a);
    #include <colorspace_fragment>
  }
`;

const sinRayo = () => null;

/** Cantante, guitarrista, bajista y pianista con su piano: mallas a tamaño humano con la luz horneada, y su reflejo en el piso. */
export function Musicos({
  Wm,
  Dm,
  H,
  arena,
  pisoY,
  metro,
}: {
  Wm: number;
  Dm: number;
  H: number;
  arena: boolean;
  /** Altura del piso de la tarima en el mundo y unidades del mundo por metro (para el reflejo). */
  pisoY: number;
  metro: number;
}) {
  const invalidar = useThree((s) => s.invalidate);
  const [mallas, setMallas] = useState<Mallas | null>(null);
  useEffect(() => {
    let vivo = true;
    void cargarMallas().then((m) => vivo && setMallas(m));
    return () => {
      vivo = false;
    };
  }, []);
  const geo = useMemo(
    () => (mallas ? unir(lugaresMusicos(Wm, Dm, arena), H, mallas) : null),
    [Wm, Dm, H, arena, mallas]
  );
  const mats = useMemo(
    () => ({
      cuerpo: new THREE.MeshBasicMaterial({
        vertexColors: true,
        color: new THREE.Color(1.25, 1.22, 1.2),
      }),
      reflejo: new THREE.ShaderMaterial({
        uniforms: {
          uPiso: { value: 0 },
          uMetro: { value: 1 },
          uMedio: { value: new THREE.Vector2(1, 1) },
        },
        vertexShader: vertexReflejo,
        fragmentShader: fragmentReflejo,
        transparent: true,
        depthWrite: false,
        // Espejada, las caras de frente quedan al revés.
        side: THREE.BackSide,
      }),
    }),
    []
  );
  mats.reflejo.uniforms.uPiso!.value = pisoY;
  mats.reflejo.uniforms.uMetro!.value = metro;
  mats.reflejo.uniforms.uMedio!.value.set(Wm / 2, Dm / 2);
  useEffect(() => invalidar(), [geo, invalidar]);
  useEffect(() => () => geo?.dispose(), [geo]);
  useEffect(
    () => () => {
      mats.cuerpo.dispose();
      mats.reflejo.dispose();
    },
    [mats]
  );
  if (!geo) return null;
  return (
    <>
      <mesh geometry={geo} material={mats.cuerpo} raycast={sinRayo} />
      <mesh
        geometry={geo}
        material={mats.reflejo}
        renderOrder={2}
        frustumCulled={false}
        raycast={sinRayo}
        userData={{ treatAsOpaque: true }}
      />
    </>
  );
}
