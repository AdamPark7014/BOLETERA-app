'use client';

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderQuality } from './quality';

/**
 * Ambiente de concierto del escenario realista: haces de luz suaves (cartulinas que giran hacia la cámara con perfil de campana, sin
 * conos ni orillas duras), bruma, destellos en los focos, el reflejo de la pantalla en el piso pulido y barras de luz al fondo.
 * Todo en METROS, en el marco del escenario (x a lo ancho, y arriba, z hacia el público). Cada efecto es una sola llamada de dibujo y
 * ninguno recibe toques.
 */

const sinRayo = () => null;
/**
 * La oclusión ambiental (N8AO) trata aparte las mallas transparentes y lee su alfa como cobertura: con luz aditiva borraba la sombra en
 * todo el rectángulo de cada haz (se veían triángulos en el piso y las paredes). `treatAsOpaque` las saca de esa pasada.
 */
const LUZ = { treatAsOpaque: true };

/** Ruido suave que se repite (64×64), compartido por la bruma y los haces. */
let _ruido: THREE.DataTexture | null = null;
function ruido(): THREE.DataTexture {
  if (_ruido) return _ruido;
  const N = 128;
  const G = 8;
  let s = 91;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const rejilla = Array.from({ length: G * G * 2 }, rnd);
  const suave = (t: number) => t * t * (3 - 2 * t);
  const valor = (x: number, y: number, escala: number, base: number) => {
    const gx = (x / N) * escala;
    const gy = (y / N) * escala;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = suave(gx - x0);
    const fy = suave(gy - y0);
    const en = (i: number, j: number) =>
      rejilla[base + (((j % escala) * G + (i % escala)) % (G * G))]!;
    const a = en(x0, y0) + (en(x0 + 1, y0) - en(x0, y0)) * fx;
    const b = en(x0, y0 + 1) + (en(x0 + 1, y0 + 1) - en(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const v = valor(x, y, 4, 0) * 0.65 + valor(x, y, 8, G * G) * 0.35;
      const i = (y * N + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.round(v * 255);
      d[i + 3] = 255;
    }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  _ruido = t;
  return t;
}

type V3 = [number, number, number];
interface Haz {
  de: V3;
  a: V3;
  r0: number;
  r1: number;
  color: string;
  fuerza: number;
}

const vertexHaz = /* glsl */ `
  attribute vec3 aDe;
  attribute vec3 aA;
  attribute vec4 aForma; // lado (-1..1), a lo largo (0..1), radio, fuerza
  attribute vec3 aCol;
  uniform float uTiempo;
  varying vec3 vP; // desplazamiento a lo ancho (m), a lo largo (0..1), radio ahí (m)
  varying vec3 vCol;
  varying float vFuerza;
  void main() {
    // Barrido lento de cada haz (la punta de abajo se mece).
    vec3 fin = aA + vec3(sin(uTiempo * 0.35 + aDe.x * 1.7), 0.0, cos(uTiempo * 0.27 + aDe.x)) * 0.25;
    vec3 a = (modelViewMatrix * vec4(aDe, 1.0)).xyz;
    vec3 b = (modelViewMatrix * vec4(fin, 1.0)).xyz;
    vec3 p = mix(a, b, aForma.y);
    vec3 lado = normalize(cross(b - a, -p));
    p += lado * aForma.x * aForma.z * length(modelViewMatrix[0].xyz);
    vP = vec3(aForma.x * aForma.z, aForma.y, aForma.z);
    vCol = aCol;
    vFuerza = aForma.w;
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }
`;
const fragmentHaz = /* glsl */ `
  uniform sampler2D uRuido;
  uniform float uTiempo;
  varying vec3 vP;
  varying vec3 vCol;
  varying float vFuerza;
  void main() {
    // Campana a lo ancho (sin orilla), núcleo más vivo junto al foco y humo que pasa por dentro.
    float x = vP.x / max(vP.z, 1e-4);
    float x2 = x * x;
    float borde = max(0.0, 1.0 - x2);
    float ancho = exp(-x2 * 3.0) * borde * borde * borde + 0.45 * exp(-x2 * 26.0) * (1.0 - vP.y);
    float fin = 1.0 - smoothstep(0.55, 1.0, vP.y);
    float largo = smoothstep(0.0, 0.04, vP.y) * pow(max(0.0, 1.0 - vP.y * 0.8), 1.6) * fin * fin;
    float humo = 0.65 + 0.7 * texture2D(uRuido, vec2(x * 0.22 + vFuerza * 7.0, vP.y * 0.9 - uTiempo * 0.03)).r;
    float a = vFuerza * ancho * largo * humo;
    // Alfa 1: la mezcla aditiva ya suma el color tal cual.
    gl_FragColor = vec4(vCol * a, 1.0);
    #include <colorspace_fragment>
  }
`;

function geometriaHaces(haces: Haz[]): THREE.BufferGeometry {
  const de: number[] = [];
  const hasta: number[] = [];
  const forma: number[] = [];
  const col: number[] = [];
  const pos: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  haces.forEach((h, i) => {
    c.set(h.color);
    for (const [lado, t] of [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ] as const) {
      pos.push(0, 0, 0);
      de.push(...h.de);
      hasta.push(...h.a);
      forma.push(lado, t, t ? h.r1 : h.r0, h.fuerza);
      col.push(c.r, c.g, c.b);
    }
    const k = i * 4;
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDe', new THREE.Float32BufferAttribute(de, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(hasta, 3));
  g.setAttribute('aForma', new THREE.Float32BufferAttribute(forma, 4));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Destellos (lente encendida de un foco): puntos redondos y suaves, del tamaño en metros que se pida. */
const vertexDestello = /* glsl */ `
  attribute vec3 aCol;
  attribute float aTam;
  uniform float uAlto;
  varying vec3 vCol;
  void main() {
    vCol = aCol;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aTam * length(modelViewMatrix[0].xyz) * projectionMatrix[1][1] * uAlto * 0.5 / -mv.z, 1.0, 96.0);
  }
`;
const fragmentDestello = /* glsl */ `
  varying vec3 vCol;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float a = exp(-r2 * 22.0) + 0.28 * exp(-r2 * 4.0) * (1.0 - r2);
    // Un destello horizontal, como el de un lente.
    a += 0.22 * exp(-q.y * q.y * 260.0) * (1.0 - abs(q.x));
    gl_FragColor = vec4(vCol * a * 1.3, 1.0);
    #include <colorspace_fragment>
  }
`;

const vertexUV = /* glsl */ `
  attribute float aCapa;
  varying vec2 vUv;
  varying float vCapa;
  void main() {
    vUv = uv;
    vCapa = aCapa;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const fragmentBruma = /* glsl */ `
  uniform sampler2D uRuido;
  uniform float uTiempo;
  varying vec2 vUv;
  varying float vCapa;
  void main() {
    float t = uTiempo;
    float n = texture2D(uRuido, vUv * vec2(1.6, 0.9) + vec2(t * 0.008, -t * 0.004) + vCapa * 0.37).r;
    float m = texture2D(uRuido, vUv * vec2(3.7, 2.1) - vec2(t * 0.013, t * 0.006) + vCapa * 0.71).r;
    float humo = smoothstep(0.12, 0.75, n * 0.7 + m * 0.5);
    float orillas = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
    // Más densa a ras de piso, se deshace hacia arriba.
    float techo = 1.0 - smoothstep(0.3, 1.0, vUv.y);
    float alto = smoothstep(0.0, 0.12, vUv.y) * pow(1.0 - vUv.y, vCapa > 0.5 ? 1.2 : 1.9) * techo * techo;
    orillas *= orillas;
    float centro = 1.0 - smoothstep(0.0, 0.5, abs(vUv.x - 0.5));
    vec3 col = mix(vec3(0.10, 0.16, 0.75), vec3(0.38, 0.16, 0.66), m);
    col = mix(col, vec3(0.85, 0.52, 0.34), centro * centro * (1.0 - vUv.y) * 0.55);
    float a = humo * orillas * alto * (vCapa > 0.5 ? 0.05 : 0.21);
    gl_FragColor = vec4(col * a, 1.0);
    #include <colorspace_fragment>
  }
`;

const fragmentReflejo = /* glsl */ `
  uniform sampler2D uPantalla;
  varying vec2 vUv;
  varying float vCapa;
  void main() {
    if (vCapa > 0.5) {
      // Charcos de luz en el piso: cálido del seguidor (1), azul (2), violeta (3) y el baño ancho del frente (4).
      vec2 q = vUv * 2.0 - 1.0;
      float r2 = dot(q, q);
      float luz = exp(-r2 * 3.0) * max(0.0, 1.0 - r2) * max(0.0, 1.0 - r2);
      vec3 tinte = vec3(1.0, 0.82, 0.62) * 0.42;
      if (vCapa > 1.5) tinte = vec3(0.22, 0.42, 1.0) * 0.34;
      if (vCapa > 2.5) tinte = vec3(0.82, 0.3, 0.95) * 0.27;
      if (vCapa > 3.5) tinte = vec3(0.34, 0.4, 0.8) * 0.2;
      gl_FragColor = vec4(tinte * luz, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // vUv.y: 0 al fondo (pegado a la pantalla) y 1 hacia el frente. La imagen se ve volteada, desenfocada y estirada, como en un piso pulido.
    vec2 uv = vec2(vUv.x, vUv.y);
    vec3 c = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      float d = float(i) * 0.035;
      c += texture2D(uPantalla, vec2(uv.x, clamp(uv.y * 0.9 + d, 0.0, 1.0)), 4.0).rgb;
    }
    c *= 0.25;
    float a = (1.0 - smoothstep(0.1, 1.0, vUv.y)) * smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    gl_FragColor = vec4((c * 0.85 + vec3(0.012, 0.018, 0.06)) * a, 1.0);
    #include <colorspace_fragment>
  }
`;

const aditivo = {
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
} as const;

export function AtmosferaEscenario({
  Wm,
  Dm,
  H,
  trussY,
  pantallaW,
  pantallaH,
  pantallaZ,
  pantalla,
  sala,
  cantante,
  charcos,
  quality,
  animar = true,
}: {
  Wm: number;
  Dm: number;
  H: number;
  trussY: number;
  pantallaW: number;
  pantallaH: number;
  pantallaZ: number;
  /** La textura de la pantalla grande (se refleja en el piso). */
  pantalla: THREE.Texture | null;
  /** Sala (con ciclorama) o arena. */
  sala: boolean;
  /** Dónde canta quien está al frente (para el seguidor); sin elenco, `null`. */
  cantante: { x: number; z: number } | null;
  /** Dónde están los demás músicos: un charco de color bajo cada uno. */
  charcos?: { x: number; z: number }[];
  quality: RenderQuality;
  /** Falso con movimiento reducido: los haces y la bruma quedan quietos. */
  animar?: boolean;
}) {
  const zFondo = -Dm / 2;
  const baja = quality === 'low';

  const { haces, destellos } = useMemo(() => {
    const haces: Haz[] = [];
    const destellos: { p: V3; color: string; tam: number }[] = [];
    const zFrente = sala ? Dm * 0.3 : zFondo + 2.8;
    const zAtras = sala ? zFondo + Dm * 0.15 : zFondo + 0.5;
    // Seguidores blancos desde la viga de adelante hacia los músicos.
    for (const u of [-0.46, -0.28, 0.28, 0.46]) {
      haces.push({
        de: [u * Wm, trussY - 0.7, zFrente],
        a: [u * Wm * 0.45, H + 1.1, zFondo + Dm * 0.45],
        r0: 0.16,
        r1: 1.35,
        color: '#ffe9c8',
        fuerza: 0.17,
      });
    }
    if (cantante) {
      haces.push({
        de: [cantante.x * 0.3, trussY - 0.7, zFrente],
        a: [cantante.x, H + 0.7, cantante.z],
        r0: 0.18,
        r1: 1.05,
        color: '#fff0d6',
        fuerza: 0.3,
      });
    }
    // Contraluces de color desde la viga de atrás, abiertos en abanico hacia el público.
    const n = baja ? 6 : 10;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      haces.push({
        de: [u * Wm * 0.95, trussY - 0.85, zAtras],
        a: [u * Wm * 1.75, H + 0.3 + (i % 2) * 2.2, Dm * 0.62 + 2 + (i % 3) * 2],
        r0: 0.18,
        r1: 1.9,
        color: i % 2 ? '#a24dff' : '#3f6bff',
        fuerza: 0.38,
      });
      destellos.push({
        p: [u * Wm * 0.95, trussY - 0.85, zAtras + 0.1],
        color: i % 2 ? '#b97aff' : '#7f9cff',
        tam: 1.1,
      });
    }
    // Luces de piso al fondo que suben (la pared de luz detrás de los músicos).
    const m = baja ? 6 : 10;
    for (let i = 0; i < m; i++) {
      const u = i / (m - 1) - 0.5;
      const x = u * Wm * 0.86;
      haces.push({
        de: [x, H + 0.12, zFondo + 1.0],
        a: [x * 1.45, H + 5.6 + (i % 2) * 1.8, zFondo + 1.6],
        r0: 0.11,
        r1: 0.85,
        color: i % 2 ? '#4f7dff' : '#8f55ff',
        fuerza: 0.5,
      });
      destellos.push({
        p: [x, H + 0.14, zFondo + 1.05],
        color: i % 2 ? '#8fb0ff' : '#c29bff',
        tam: 0.75,
      });
    }
    // Lentes de la viga de adelante (donde cuelgan los focos).
    const k = sala ? 14 : 13;
    for (let i = 0; i < k; i++) {
      const f = (i + 0.5) / k - 0.5;
      destellos.push({
        p: [f * Wm * (sala ? 1.2 : 1.0), trussY - 0.8, zFrente + 0.18],
        color: i % 3 === 0 ? '#ffe2b4' : '#cfdcff',
        tam: i % 3 === 0 ? 1.5 : 0.8,
      });
    }
    return { haces, destellos };
  }, [Wm, Dm, H, trussY, zFondo, sala, cantante, baja]);

  const geoHaces = useMemo(() => geometriaHaces(haces), [haces]);
  const geoDestellos = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const col: number[] = [];
    const tam: number[] = [];
    const c = new THREE.Color();
    for (const d of destellos) {
      pos.push(...d.p);
      c.set(d.color);
      col.push(c.r, c.g, c.b);
      tam.push(d.tam);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aTam', new THREE.Float32BufferAttribute(tam, 1));
    return g;
  }, [destellos]);

  // Bruma: dos láminas (una detrás de los músicos, otra baja al frente) en una sola malla.
  const geoBruma = useMemo(() => {
    const lamina = (w: number, h: number, z: number, capa: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      g.translate(0, H + h / 2 - 0.05, z);
      g.setAttribute('aCapa', new THREE.Float32BufferAttribute([capa, capa, capa, capa], 1));
      return g;
    };
    const partes = [
      lamina(Wm * 1.5, Math.max(5, (trussY - H) * 0.95), zFondo + Dm * 0.2, 0),
      lamina(Wm * 1.25, 3.0, Dm * 0.44, 1),
    ];
    const g = mergeGeometries(partes)!;
    partes.forEach((p) => p.dispose());
    return g;
  }, [Wm, Dm, H, trussY, zFondo]);

  const geoReflejo = useMemo(() => {
    const largo = Math.min(pantallaH * 1.6, Dm * 0.72);
    const g = new THREE.PlaneGeometry(pantallaW, largo);
    g.rotateX(-Math.PI / 2);
    // Al girar, v = 0 queda al frente: se voltea para que v = 0 sea el fondo.
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    g.translate(0, H + 0.012, Math.max(zFondo + 0.3, pantallaZ) + largo / 2);
    g.setAttribute('aCapa', new THREE.Float32BufferAttribute([0, 0, 0, 0], 1));
    const charco = (w: number, d: number, x: number, z: number, capa: number, y: number) => {
      const c = new THREE.PlaneGeometry(w, d);
      c.rotateX(-Math.PI / 2);
      c.translate(x, H + y, z);
      c.setAttribute('aCapa', new THREE.Float32BufferAttribute([capa, capa, capa, capa], 1));
      return c;
    };
    const partes = [g, charco(Wm * 1.05, Dm * 0.8, 0, Dm * 0.2, 4, 0.013)];
    if (cantante) partes.push(charco(4.2, 3.0, cantante.x, cantante.z, 1, 0.016));
    (charcos ?? []).forEach((c, i) =>
      partes.push(charco(3.8, 2.8, c.x, c.z, 2 + (i % 2), 0.017 + i * 0.001))
    );
    const junta = mergeGeometries(partes)!;
    partes.forEach((p) => p.dispose());
    return junta;
  }, [pantallaW, pantallaH, pantallaZ, Wm, Dm, H, zFondo, cantante, charcos]);

  // Barras de luz verticales al fondo, entre el piso y la pantalla (solo en sala, donde hay ciclorama).
  const geoBarras = useMemo(() => {
    const partes: THREE.BufferGeometry[] = [];
    const c = new THREE.Color();
    const n = 22;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      const alto = 1.3 + 1.5 * Math.abs(Math.sin(i * 1.9));
      const g = new THREE.PlaneGeometry(0.075, alto);
      g.translate(u * Wm * 0.92, H + alto / 2, zFondo + 0.3);
      c.set(i % 3 === 0 ? '#9a5cff' : '#4c7dff');
      const col = new Float32Array(g.attributes.position!.count * 3);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        // Más viva abajo, se apaga arriba.
        const f = pos.getY(k) - H < alto * 0.5 ? 0.85 : 0.08;
        col[k * 3] = c.r * f;
        col[k * 3 + 1] = c.g * f;
        col[k * 3 + 2] = c.b * f;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      partes.push(g);
    }
    const g = mergeGeometries(partes)!;
    partes.forEach((p) => p.dispose());
    return g;
  }, [Wm, H, zFondo]);

  const mats = useMemo(() => {
    const t = { value: 0 };
    const r = { value: ruido() };
    return {
      tiempo: t,
      haz: new THREE.ShaderMaterial({
        uniforms: { uTiempo: t, uRuido: r },
        vertexShader: vertexHaz,
        fragmentShader: fragmentHaz,
        ...aditivo,
      }),
      destello: new THREE.ShaderMaterial({
        uniforms: { uAlto: { value: 1000 } },
        vertexShader: vertexDestello,
        fragmentShader: fragmentDestello,
        ...aditivo,
      }),
      bruma: new THREE.ShaderMaterial({
        uniforms: { uTiempo: t, uRuido: r },
        vertexShader: vertexUV,
        fragmentShader: fragmentBruma,
        ...aditivo,
      }),
      reflejo: new THREE.ShaderMaterial({
        uniforms: { uPantalla: { value: null as THREE.Texture | null } },
        vertexShader: vertexUV,
        fragmentShader: fragmentReflejo,
        ...aditivo,
      }),
      barras: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...aditivo }),
    };
  }, []);
  mats.reflejo.uniforms.uPantalla!.value = pantalla;

  useEffect(
    () => () => {
      geoHaces.dispose();
      geoDestellos.dispose();
      geoBruma.dispose();
      geoReflejo.dispose();
      geoBarras.dispose();
    },
    [geoHaces, geoDestellos, geoBruma, geoReflejo, geoBarras]
  );
  useEffect(
    () => () => {
      mats.haz.dispose();
      mats.destello.dispose();
      mats.bruma.dispose();
      mats.reflejo.dispose();
      mats.barras.dispose();
    },
    [mats]
  );
  useFrame(({ clock, size, viewport }) => {
    if (animar) mats.tiempo.value = clock.elapsedTime;
    mats.destello.uniforms.uAlto!.value = size.height * viewport.dpr;
  });

  return (
    <>
      <mesh
        geometry={geoReflejo}
        material={mats.reflejo}
        renderOrder={1}
        raycast={sinRayo}
        userData={LUZ}
      />
      {sala ? (
        <mesh geometry={geoBarras} material={mats.barras} raycast={sinRayo} userData={LUZ} />
      ) : null}
      {baja ? null : (
        <mesh
          geometry={geoBruma}
          material={mats.bruma}
          renderOrder={3}
          frustumCulled={false}
          raycast={sinRayo}
          userData={LUZ}
        />
      )}
      {baja ? null : (
        <mesh
          geometry={geoHaces}
          material={mats.haz}
          renderOrder={4}
          frustumCulled={false}
          raycast={sinRayo}
          userData={LUZ}
        />
      )}
      <points
        geometry={geoDestellos}
        material={mats.destello}
        renderOrder={5}
        frustumCulled={false}
        raycast={sinRayo}
        userData={LUZ}
      />
    </>
  );
}
