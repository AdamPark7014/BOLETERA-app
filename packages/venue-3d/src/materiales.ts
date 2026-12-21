import * as THREE from 'three';

/**
 * Materiales del visor realista. Todo se hace en el sombreador y con texturas diminutas hechas aquí mismo (nada que descargar):
 *  - resplandor del escenario sobre butacas, gradas y público (un foco que se apaga con la distancia y respira, en vez de luces
 *    dinámicas, que en un teléfono costarían el cuadro);
 *  - variación de grano en el concreto (ruido por posición en el mundo);
 *  - público: un solo modelo con tres colores por persona (ropa, piel, pelo) por instancia.
 */

export interface LuzEscenario {
  pos: THREE.Vector3;
  color: THREE.Color;
  /** Distancia a la que el resplandor cae a ~37 %. */
  radio: { value: number };
  intensidad: { value: number };
}

/** Uniformes compartidos por TODOS los materiales: se cambian una vez por cuadro, no por material. */
export const luzEscenario = {
  uGlowPos: { value: new THREE.Vector3(0, 1, -3) },
  uGlowColor: { value: new THREE.Color('#ffb36b') },
  uGlowK: { value: new THREE.Vector2(8, 0.9) },
  uGlowB: { value: new THREE.Color('#7a5cff') },
  uTime: { value: 0 },
  uSala: { value: new THREE.Color('#ffd9a8') },
  uSalaK: { value: 0.0 },
};

type Opciones = {
  /** Cuánto varía el grano del color (0 = nada). */
  ruido?: number;
  /** Escala del grano en 1/unidades del mundo. */
  ruidoEscala?: number;
  persona?: boolean;
  /** Cuánto del resplandor del escenario le llega (1 = todo). */
  resplandor?: number;
};

const NOISE = /* glsl */ `
float btHash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float btNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(btHash(i+vec3(0,0,0)),btHash(i+vec3(1,0,0)),f.x), mix(btHash(i+vec3(0,1,0)),btHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(btHash(i+vec3(0,0,1)),btHash(i+vec3(1,0,1)),f.x), mix(btHash(i+vec3(0,1,1)),btHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}`;

/** Agrega al material estándar el resplandor del escenario, el grano y (opcional) los colores por persona. */
export function conResplandor<T extends THREE.Material>(mat: T, op: Opciones = {}): T {
  const ruido = op.ruido ?? 0;
  const escala = op.ruidoEscala ?? 40;
  const persona = op.persona === true;
  const k = op.resplandor ?? 1;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, luzEscenario);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWP; varying vec3 vWN;
${persona ? 'attribute vec3 aMask; attribute vec3 aSkin; attribute vec3 aHair; varying vec3 vTint;' : ''}`
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
${
  persona
    ? `{ vec3 cloth = vec3(1.0);
#ifdef USE_INSTANCING_COLOR
  cloth = instanceColor.rgb;
#endif
  vTint = aMask.x * cloth + aMask.y * aSkin + aMask.z * aHair; }`
    : ''
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
#endif
  wp = modelMatrix * wp; vWP = wp.xyz;
  vec3 wn = objectNormal;
#ifdef USE_INSTANCING
  wn = mat3(instanceMatrix) * wn;
#endif
  vWN = normalize(mat3(modelMatrix) * wn); }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uGlowPos; uniform vec3 uGlowColor; uniform vec2 uGlowK; uniform vec3 uGlowB; uniform float uTime;
uniform vec3 uSala; uniform float uSalaK;
varying vec3 vWP; varying vec3 vWN;
${persona ? 'varying vec3 vTint;' : ''}
${NOISE}`
      )
      .replace(
        '#include <color_fragment>',
        persona
          ? 'diffuseColor.rgb *= vTint;'
          : `#include <color_fragment>
${ruido > 0 ? `diffuseColor.rgb *= 1.0 + ${ruido.toFixed(3)} * (btNoise(vWP * ${escala.toFixed(1)}) - 0.5) * 2.0;` : ''}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 toS = uGlowPos - vWP;
  float dS = length(toS);
  vec3 Ls = toS / max(dS, 1e-4);
  float fall = exp(-pow(dS / max(uGlowK.x, 1e-3), 1.5));
  float ndl = clamp(dot(normalize(vWN), Ls) * 0.65 + 0.35, 0.0, 1.0);
  float wob = 0.5 + 0.5 * sin(uTime * 0.8 + vWP.x * 5.0 - vWP.z * 3.0);
  vec3 wash = mix(uGlowColor, uGlowB, 0.35 * wob);
  reflectedLight.directDiffuse += diffuseColor.rgb * wash * (fall * ndl * uGlowK.y * ${k.toFixed(3)});
  // Luz de sala: un baño parejo desde arriba (la de antes del show y la de los partidos).
  float up = clamp(normalize(vWN).y * 0.5 + 0.5, 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSala * (uSalaK * (0.35 + 0.65 * up));
}`
      );
  };
  mat.customProgramCacheKey = () => `btglow-${persona ? 'p' : 'n'}-${ruido}-${escala}-${k}`;
  return mat;
}

/** Textura de normales de una tela tejida: 64×64, se repite. */
export function normalTela(): THREE.DataTexture {
  const N = 64;
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x / N) * Math.PI * 2 * 8;
      const v = (y / N) * Math.PI * 2 * 8;
      // Trama: hilos que pasan por arriba y por abajo, y un grano fino encima.
      const hilo = Math.sin(u) * Math.sin(v) * 0.5 + 0.5;
      const grano = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 0.08;
      h[y * N + x] = hilo * 0.9 + Math.abs(grano);
    }
  const d = new Uint8Array(N * N * 4);
  const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)]!;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      d[i] = Math.round(((-dx / l) * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round(((-dy / l) * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Pieles, pelos y ropas de la gente: tonos reales, no gris. */
export const PIELES = ['#f1c9a5', '#e2b48f', '#c98f6a', '#a8704d', '#7b4a31', '#5a3524', '#f4d3b8'];
export const PELOS = ['#16110e', '#2a1c14', '#4a3020', '#6b4b2b', '#a67c45', '#cfc7b8', '#0c0c0e', '#3d2a1d'];
export const ROPAS = [
  '#2f3a4a',
  '#8a2b3a',
  '#d9d4c7',
  '#1f1f23',
  '#335c4d',
  '#b8892f',
  '#4d5f8c',
  '#7a3c63',
  '#c25a3c',
  '#58626b',
  '#e8e2d2',
  '#2a2f45',
];

/** Listones de madera de nogal para el muro de la sala (512 × 512, se repite). Hecho en un lienzo: nada que descargar. */
export function maderaListones(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const N = 512;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d');
  if (!g) return null;
  let r = 1234567;
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  const ancho = 32;
  for (let x = 0; x < N; x += ancho) {
    // Nogal muy oscuro (la sala está a oscuras: casi negro con un fondo cálido que se asoma con la luz del escenario).
    const l = 9 + rnd() * 5;
    const h = 20 + rnd() * 8;
    g.fillStyle = `hsl(${h}, 34%, ${l}%)`;
    g.fillRect(x, 0, ancho, N);
    // Veta: hilos verticales finos, algunos más claros y otros más oscuros.
    for (let i = 0; i < 26; i++) {
      const vx = x + 2 + rnd() * (ancho - 4);
      g.fillStyle = rnd() > 0.5 ? `rgba(214,150,96,${0.03 + rnd() * 0.05})` : `rgba(10,4,0,${0.12 + rnd() * 0.14})`;
      g.fillRect(vx, rnd() * N * 0.3, 0.8 + rnd(), N * (0.4 + rnd() * 0.6));
    }
    // Junta oscura y filo claro.
    g.fillStyle = 'rgba(6,3,1,0.9)';
    g.fillRect(x, 0, 2.5, N);
    g.fillStyle = 'rgba(255,205,150,0.05)';
    g.fillRect(x + 2.5, 0, 1.2, N);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
