'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { beamFragment, beamVertex, trussTexture, type StagePose } from './ConcertStage';
import type { RenderQuality } from './quality';

/**
 * Qué se ve en la pantalla grande del escenario. Con `url` va el arte del evento (recortado a la pantalla alrededor de su `foco`);
 * con `titulo` se escribe encima; sin arte, el título sobre su `color`; sin nada, una pantalla apagada y limpia.
 */
export type PantallaEscenario = {
  /** Arte del evento (https o data:). Debe poder leerse desde el visor (CORS); si falla, se cae al título sobre el color. */
  url?: string;
  /** Punto del arte que no se debe cortar (0–1, de izquierda a derecha y de arriba a abajo). Por omisión el centro. */
  foco?: [number, number];
  titulo?: string;
  subtitulo?: string;
  /** Color de fondo cuando no hay arte (`#RRGGBB`). */
  color?: string;
};

const ASPECTO = 2.4;
const TEX_W = 1536;
const TEX_H = Math.round(TEX_W / ASPECTO);

function oscurecer(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function dibujarPantalla(g: CanvasRenderingContext2D, p: PantallaEscenario | undefined, img: HTMLImageElement | null) {
  const W = TEX_W;
  const H = TEX_H;
  const base = p?.color && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#1b2233';
  const fondo = g.createLinearGradient(0, 0, W, H);
  fondo.addColorStop(0, oscurecer(base, 0.55));
  fondo.addColorStop(1, oscurecer(base, 0.2));
  g.fillStyle = fondo;
  g.fillRect(0, 0, W, H);
  const conTitulo = Boolean(p?.titulo?.trim());
  if (img && img.naturalWidth > 0) {
    // «Cover» alrededor del foco: llena su zona sin deformar el arte. Con título, el arte ocupa el 70 % de la derecha y el
    // título el resto (como un cartel); sin título, toda la pantalla.
    const rx = conTitulo ? W * 0.3 : 0;
    const rw = W - rx;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const escala = Math.max(rw / iw, H / ih);
    const sw = rw / escala;
    const sh = H / escala;
    const fx = Math.min(1, Math.max(0, p?.foco?.[0] ?? 0.5));
    const fy = Math.min(1, Math.max(0, p?.foco?.[1] ?? 0.5));
    const sx = Math.min(iw - sw, Math.max(0, fx * iw - sw / 2));
    const sy = Math.min(ih - sh, Math.max(0, fy * ih - sh / 2));
    g.drawImage(img, sx, sy, sw, sh, rx, 0, rw, H);
  }
  const titulo = p?.titulo?.trim();
  if (titulo) {
    if (img) {
      const velo = g.createLinearGradient(W * 0.3, 0, W * 0.58, 0);
      velo.addColorStop(0, 'rgba(0,0,0,1)');
      velo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = '#000';
      g.fillRect(0, 0, W * 0.3, H);
      g.fillStyle = velo;
      g.fillRect(W * 0.3, 0, W * 0.28, H);
    }
    // Dos líneas como máximo, la primera blanca y la última dorada.
    const palabras = titulo.toUpperCase().split(/\s+/);
    let lineas: string[] = [titulo.toUpperCase()];
    if (palabras.length > 1) {
      const corte = Math.ceil(palabras.length / 2);
      lineas = [palabras.slice(0, corte).join(' '), palabras.slice(corte).join(' ')];
    }
    const izq = W * 0.058;
    const ancho = W * (img ? 0.37 : 0.84);
    let tam = H * 0.17;
    g.font = `700 ${tam}px "Cormorant Garamond", "Playfair Display", Georgia, "Times New Roman", serif`;
    const mayor = Math.max(...lineas.map((l) => g.measureText(l).width));
    if (mayor > ancho) tam = (tam * ancho) / mayor;
    g.font = `700 ${tam}px "Cormorant Garamond", "Playfair Display", Georgia, "Times New Roman", serif`;
    g.textBaseline = 'alphabetic';
    g.textAlign = img ? 'left' : 'center';
    const x0 = img ? izq : W / 2;
    const alto = lineas.length * tam * 1.04;
    let y = H * 0.5 - alto / 2 + tam * 0.86 - (p?.subtitulo ? tam * 0.3 : 0);
    lineas.forEach((l, i) => {
      g.fillStyle = i === lineas.length - 1 && lineas.length > 1 ? '#e6d3a8' : '#f4f0e8';
      g.fillText(l, x0, y);
      y += tam * 1.04;
    });
    if (p?.subtitulo) {
      g.strokeStyle = 'rgba(230,211,168,0.75)';
      g.lineWidth = Math.max(1.5, H * 0.004);
      g.beginPath();
      const x1 = img ? izq : W * 0.3;
      const x2 = img ? izq + Math.min(ancho, mayor) : W * 0.7;
      g.moveTo(x1, y - tam * 0.62);
      g.lineTo(x2, y - tam * 0.62);
      g.stroke();
      const st = tam * 0.3;
      g.font = `500 ${st}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;
      g.fillStyle = '#d8d2c4';
      (g as unknown as { letterSpacing?: string }).letterSpacing = `${st * 0.28}px`;
      g.fillText(p.subtitulo.toUpperCase(), x0, y + st * 0.5);
      (g as unknown as { letterSpacing?: string }).letterSpacing = '0px';
    }
  }
}

/** La pantalla del escenario como textura: se pinta al montar (título/color) y otra vez cuando llega el arte. */
function usePantalla(p: PantallaEscenario | undefined) {
  const estado = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = TEX_W;
    canvas.height = TEX_H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return { canvas, g: canvas.getContext('2d')!, tex };
  }, []);
  const clave = `${p?.url ?? ''}|${p?.foco?.join(',') ?? ''}|${p?.titulo ?? ''}|${p?.subtitulo ?? ''}|${p?.color ?? ''}`;
  useEffect(() => {
    if (!estado) return;
    let vivo = true;
    dibujarPantalla(estado.g, p, null);
    estado.tex.needsUpdate = true;
    if (p?.url) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!vivo) return;
        dibujarPantalla(estado.g, p, img);
        estado.tex.needsUpdate = true;
      };
      // Sin permiso de lectura (CORS) o sin red: queda el título sobre su color, que ya está pintado.
      img.onerror = () => undefined;
      img.src = p.url;
    }
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, clave]);
  return estado?.tex ?? null;
}

function texturaCiclorama(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  // Azul de teatro, no de bandera: poco saturado, oscuro arriba y a los lados, con un baño más claro detrás de los músicos.
  const d = g.createLinearGradient(0, 0, 0, 256);
  d.addColorStop(0, '#03060e');
  d.addColorStop(0.3, '#08122d');
  d.addColorStop(0.62, '#0c1d52');
  d.addColorStop(1, '#16306f');
  g.fillStyle = d;
  g.fillRect(0, 0, 256, 256);
  const baño = g.createRadialGradient(128, 214, 6, 128, 214, 150);
  baño.addColorStop(0, 'rgba(70,112,200,0.42)');
  baño.addColorStop(0.6, 'rgba(40,70,150,0.14)');
  baño.addColorStop(1, 'rgba(20,40,110,0)');
  g.fillStyle = baño;
  g.fillRect(0, 0, 256, 256);
  const lados = g.createLinearGradient(0, 0, 256, 0);
  lados.addColorStop(0, 'rgba(0,0,0,0.82)');
  lados.addColorStop(0.3, 'rgba(0,0,0,0.12)');
  lados.addColorStop(0.7, 'rgba(0,0,0,0.12)');
  lados.addColorStop(1, 'rgba(0,0,0,0.82)');
  g.fillStyle = lados;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function texturaTelon(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  for (let x = 0; x < 256; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 2 * 9);
    const l = 6 + v * 13;
    g.fillStyle = `hsl(222, 46%, ${l}%)`;
    g.fillRect(x, 0, 1, 64);
  }
  // Cae en sombra hacia el techo y hacia el piso (el telón no es una cinta de un solo color).
  const alto = g.createLinearGradient(0, 0, 0, 64);
  alto.addColorStop(0, 'rgba(0,0,0,0.78)');
  alto.addColorStop(0.35, 'rgba(0,0,0,0.1)');
  alto.addColorStop(0.8, 'rgba(0,0,0,0.0)');
  alto.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = alto;
  g.fillRect(0, 0, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function texturaCharco(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(128, 64, 4, 128, 64, 124);
  r.addColorStop(0, 'rgba(150,172,255,0.5)');
  r.addColorStop(0.55, 'rgba(80,104,210,0.22)');
  r.addColorStop(1, 'rgba(40,60,150,0)');
  g.save();
  g.translate(0, 0);
  g.scale(1, 0.5);
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Parte = THREE.BufferGeometry;
function cil(rt: number, rb: number, h: number, x: number, y: number, z: number, rx = 0, rz = 0): Parte {
  const g = new THREE.CylinderGeometry(rt, rb, h, 10);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
function esf(r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): Parte {
  const g = new THREE.SphereGeometry(r, 14, 10);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}
function caja(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): Parte {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

/** Una persona de pie, en metros, con los pies en el origen. */
function persona(): Parte[] {
  return [
    cil(0.085, 0.065, 0.88, -0.1, 0.44, 0),
    cil(0.085, 0.065, 0.88, 0.1, 0.44, 0),
    cil(0.2, 0.165, 0.64, 0, 1.2, 0),
    caja(0.46, 0.1, 0.22, 0, 1.47, 0),
    cil(0.05, 0.05, 0.12, 0, 1.58, 0),
    esf(0.105, 0, 1.69, 0, 1, 1.15, 1.05),
  ];
}

function geometriaViolinista(): Parte {
  return mergeGeometries([
    ...persona(),
    cil(0.045, 0.04, 0.5, -0.22, 1.42, 0.16, -1.15),
    esf(0.11, -0.1, 1.56, 0.3, 1, 0.34, 1.7),
    cil(0.045, 0.04, 0.5, 0.26, 1.28, 0.16, -0.95),
    cil(0.01, 0.01, 0.8, 0.0, 1.34, 0.46, 0, Math.PI / 2 - 0.15),
  ])!;
}
function geometriaCantante(): Parte {
  return mergeGeometries([
    ...persona(),
    cil(0.045, 0.04, 0.56, 0.24, 1.3, 0.17, -1.2),
    cil(0.045, 0.04, 0.6, -0.26, 1.15, 0, 0, -0.08),
    cil(0.011, 0.011, 1.55, 0.2, 0.78, 0.42),
    cil(0.17, 0.17, 0.02, 0.2, 0.01, 0.42),
    esf(0.035, 0.2, 1.57, 0.42),
  ])!;
}
function geometriaContrabajista(): Parte {
  return mergeGeometries([
    ...persona(),
    esf(0.3, 0.34, 0.86, 0.28, 1, 1.5, 0.42),
    cil(0.03, 0.025, 1.0, 0.34, 1.95, 0.28),
    cil(0.045, 0.04, 0.58, 0.18, 1.25, 0.1, -0.9),
    cil(0.045, 0.04, 0.6, -0.26, 1.15, 0, 0, -0.08),
  ])!;
}
function geometriaPianista(): Parte {
  const tronco = cil(0.2, 0.17, 0.6, 0, 0.98, 0);
  return mergeGeometries([
    cil(0.22, 0.22, 0.07, 0, 0.5, 0),
    cil(0.02, 0.02, 0.48, -0.15, 0.24, -0.15),
    cil(0.02, 0.02, 0.48, 0.15, 0.24, 0.15),
    cil(0.085, 0.075, 0.5, -0.1, 0.6, 0.3, Math.PI / 2),
    cil(0.085, 0.075, 0.5, 0.1, 0.6, 0.3, Math.PI / 2),
    cil(0.07, 0.055, 0.5, -0.1, 0.3, 0.52),
    cil(0.07, 0.055, 0.5, 0.1, 0.3, 0.52),
    tronco,
    caja(0.46, 0.1, 0.22, 0, 1.28, 0),
    cil(0.05, 0.05, 0.1, 0, 1.38, 0.01),
    esf(0.105, 0, 1.49, 0.03, 1, 1.15, 1.05),
    cil(0.045, 0.04, 0.62, -0.22, 1.02, 0.3, -1.15),
    cil(0.045, 0.04, 0.62, 0.22, 1.02, 0.3, -1.15),
  ])!;
}
function geometriaPiano(): { negro: Parte; teclas: Parte } {
  const lid = new THREE.BoxGeometry(2.0, 0.035, 1.45);
  lid.translate(0, 0, -0.725);
  lid.rotateX(0.62);
  lid.translate(0, 1.02, 0.77);
  const negro = mergeGeometries([
    caja(2.1, 0.26, 1.55, 0, 0.88, 0),
    lid,
    cil(0.05, 0.045, 0.76, -0.9, 0.38, 0.6),
    cil(0.05, 0.045, 0.76, 0.9, 0.38, 0.6),
    cil(0.05, 0.045, 0.76, 0.0, 0.38, -0.6),
    cil(0.012, 0.012, 0.72, -0.85, 1.28, -0.2, 0.0, 0.0),
  ])!;
  const teclas = caja(0.55, 0.03, 1.3, 1.35, 0.8, 0);
  return { negro, teclas };
}

const MAT_SILUETA = new THREE.MeshStandardMaterial({ color: '#06070b', roughness: 0.6, metalness: 0, envMapIntensity: 0.2 });
const MAT_PIANO = new THREE.MeshStandardMaterial({ color: '#040508', roughness: 0.3, metalness: 0.2, envMapIntensity: 0.4 });

function Siluetas({ H, Dm }: { H: number; Dm: number }) {
  const g = useMemo(
    () => ({
      violin: geometriaViolinista(),
      cantante: geometriaCantante(),
      bajo: geometriaContrabajista(),
      pianista: geometriaPianista(),
      piano: geometriaPiano(),
    }),
    []
  );
  const zFondo = -Dm * 0.2;
  return (
    <group position={[0, H, 0]}>
      <mesh geometry={g.violin} material={MAT_SILUETA} position={[-5.4, 0, zFondo + 1.3]} rotation={[0, 0.25, 0]} />
      <mesh geometry={g.cantante} material={MAT_SILUETA} position={[-0.9, 0, zFondo + 3.2]} rotation={[0, 0.05, 0]} />
      <mesh geometry={g.bajo} material={MAT_SILUETA} position={[5.4, 0, zFondo + 0.8]} rotation={[0, -0.3, 0]} />
      <group position={[0.6, 0, zFondo]} rotation={[0, 0.12, 0]}>
        <mesh geometry={g.piano.negro} material={MAT_PIANO} />
        <mesh geometry={g.piano.teclas}>
          <meshStandardMaterial color="#d9d3c4" roughness={0.4} />
        </mesh>
        <mesh geometry={g.pianista} material={MAT_SILUETA} position={[2.2, 0, 0.05]} rotation={[0, -Math.PI / 2, 0]} />
      </group>
    </group>
  );
}

/** Haces blancos abiertos desde la viga hacia el piso, a los lados de la pantalla (los que dibuja la maqueta de Blender). */
function Haces({ Wm, Dm, H, trussY }: { Wm: number; Dm: number; H: number; trussY: number }) {
  const lista = useMemo(() => {
    const out: { origen: THREE.Vector3; largo: number; radio: number; q: THREE.Quaternion }[] = [];
    const abajo = new THREE.Vector3(0, -1, 0);
    for (const lado of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const origen = new THREE.Vector3(lado * (Wm * 0.4 + i * 0.5), trussY, Dm * 0.22);
        const fin = new THREE.Vector3(lado * (Wm * 0.43 + i * 1.1), H, Dm * 0.3 + i * 1.5);
        const dir = fin.clone().sub(origen);
        const largo = dir.length() * 1.04;
        dir.normalize();
        out.push({
          origen,
          largo,
          radio: largo * (0.034 + 0.005 * i),
          q: new THREE.Quaternion().setFromUnitVectors(abajo, dir),
        });
      }
    }
    return out;
  }, [Wm, Dm, H, trussY]);
  const materiales = useMemo(
    () =>
      lista.map(
        (h) =>
          new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color('#fff4de') },
              uLen: { value: h.largo },
              uOpacity: { value: 0.55 },
            },
            vertexShader: beamVertex,
            fragmentShader: beamFragment,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          })
      ),
    [lista]
  );
  const geos = useMemo(
    () =>
      lista.map((h) => {
        const g = new THREE.ConeGeometry(h.radio, h.largo, 28, 1, true);
        g.rotateX(Math.PI);
        g.translate(0, -h.largo / 2, 0);
        return g;
      }),
    [lista]
  );
  return (
    <group>
      {lista.map((h, i) => (
        <group key={i} position={h.origen} quaternion={h.q}>
          <mesh geometry={geos[i]} material={materiales[i]} frustumCulled={false} />
        </group>
      ))}
    </group>
  );
}

/**
 * Escenario de sala (auditorio, teatro): tarima oscura, ciclorama y telones azules, pantalla grande con el arte del evento,
 * vigas negras con focos, haces blancos y músicos en silueta. Solo del dibujo realista; el de siempre sigue siendo `ConcertStage`.
 */
export function EscenarioSala({
  pose,
  z,
  metro,
  pantalla,
  quality,
  techo,
}: {
  /** Altura del techo de la sala (unidades del mundo, sobre el piso): el ciclorama y los telones llegan hasta ahí. */
  techo: number;
  pose?: StagePose;
  z: number;
  metro: number;
  pantalla?: PantallaEscenario;
  quality: RenderQuality;
}) {
  const Wm = Math.max(6, (pose?.width ?? 8.4) / metro);
  const Dm = Math.max(4, (pose?.depth ?? 3.1) / metro);
  const H = Math.max(0.3, (pose?.height ?? 1.2 * metro) / metro);
  const px = pose?.x ?? 0;
  const py = pose?.y ?? 0;
  const pz = pose?.z ?? z;
  const rotY = pose?.rotation ?? 0;
  const pantallaW = Wm * 0.7;
  const pantallaH = pantallaW / ASPECTO;
  const pantallaY = H + 3.3 + pantallaH / 2;
  const trussY = H + 3.3 + pantallaH + 1.5;
  const zFondo = -Dm / 2;
  const altoCiclo = Math.max(trussY + 2, (techo - py) / metro - H);
  const tex = usePantalla(pantalla);
  const ciclorama = useMemo(() => texturaCiclorama(), []);
  const telon = useMemo(() => {
    const t = texturaTelon();
    if (t) t.repeat.set(3, 1);
    return t;
  }, []);
  const charco = useMemo(() => texturaCharco(), []);
  const celosia = useMemo(() => {
    const t = trussTexture()?.clone();
    if (t) {
      t.needsUpdate = true;
      t.repeat.set(Math.round(Wm * 0.9), 1);
    }
    return t;
  }, [Wm]);
  const focos = useRef<THREE.InstancedMesh>(null);
  const puntos = useRef<THREE.InstancedMesh>(null);
  const nFocos = 14;
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const m = focos.current;
    if (m) {
      for (let i = 0; i < nFocos; i++) {
        o.position.set(((i + 0.5) / nFocos - 0.5) * Wm * 1.2, trussY - 0.62, Dm * 0.3);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    }
    const p = puntos.current;
    if (p) {
      let k = 0;
      for (let fila = 0; fila < 3; fila++)
        for (let c = 0; c < 9; c++) {
          o.position.set((c / 8 - 0.5) * Wm * 0.62, H + 0.012, Dm * (0.16 + fila * 0.1));
          o.updateMatrix();
          p.setMatrixAt(k++, o.matrix);
        }
      p.instanceMatrix.needsUpdate = true;
    }
  }, [Wm, Dm, H, trussY]);

  return (
    <group position={[px, py, pz]} rotation={[0, rotY, 0]} scale={metro}>
      {/* Tarima: negro azulado pulido; el canto lleva una línea cálida. */}
      <mesh position={[0, H / 2, 0]}>
        <boxGeometry args={[Wm, H, Dm]} />
        <meshLambertMaterial color="#0a0d18" />
      </mesh>
      <mesh position={[0, H - 0.06, Dm / 2 + 0.02]}>
        <boxGeometry args={[Wm, 0.05, 0.03]} />
        <meshStandardMaterial color="#000" emissive="#ff9f45" emissiveIntensity={0.85} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, H + 0.01, Dm * 0.08]}>
        <planeGeometry args={[Wm * 0.92, Dm * 0.9]} />
        <meshBasicMaterial map={charco ?? undefined} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <instancedMesh ref={puntos} args={[undefined, undefined, 27]}>
        <cylinderGeometry args={[0.06, 0.06, 0.012, 10]} />
        <meshBasicMaterial color="#c8d4ff" toneMapped={false} />
      </instancedMesh>

      {/* Ciclorama y telones. */}
      <mesh position={[0, H + altoCiclo / 2, zFondo + 0.2]}>
        <planeGeometry args={[Wm * 2.1, altoCiclo]} />
        <meshBasicMaterial map={ciclorama ?? undefined} color="#d0dcf6" />
      </mesh>
      {[-1, 1].map((lado) => (
        <mesh key={lado} position={[lado * (Wm / 2 + 1.5), H + altoCiclo / 2, zFondo + Dm * 0.3]}>
          <boxGeometry args={[3.2, altoCiclo, 0.6]} />
          <meshStandardMaterial map={telon ?? undefined} color="#ffffff" roughness={0.92} emissive="#0a1a40" emissiveIntensity={0.22} />
        </mesh>
      ))}

      {/* Pantalla: el arte del evento, sin deformarlo, con un filo dorado fino arriba y abajo. */}
      <mesh position={[0, pantallaY, zFondo + 1.5]}>
        <boxGeometry args={[pantallaW + 0.2, pantallaH + 0.2, 0.18]} />
        <meshStandardMaterial color="#05060a" roughness={0.6} />
      </mesh>
      <mesh position={[0, pantallaY, zFondo + 1.6]}>
        <planeGeometry args={[pantallaW, pantallaH]} />
        <meshBasicMaterial map={tex ?? undefined} color="#f2f2f2" toneMapped={false} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, pantallaY + s * (pantallaH / 2 + 0.1), zFondo + 1.6]}>
          <boxGeometry args={[pantallaW + 0.2, 0.05, 0.1]} />
          <meshStandardMaterial color="#000" emissive="#d9b56a" emissiveIntensity={0.9} toneMapped={false} />
        </mesh>
      ))}

      {/* Vigas negras con focos. */}
      {[Dm * 0.3, zFondo + Dm * 0.15].map((zz, i) => (
        <mesh key={i} position={[0, trussY - i * 0.4, zz]}>
          <boxGeometry args={[Wm * 1.3, 0.55, 0.55]} />
          <meshStandardMaterial
            color="#16171c"
            metalness={0.7}
            roughness={0.45}
            alphaMap={celosia ?? undefined}
            alphaTest={0.5}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      <instancedMesh ref={focos} args={[undefined, undefined, nFocos]}>
        <boxGeometry args={[0.32, 0.34, 0.32]} />
        <meshStandardMaterial color="#08090c" roughness={0.6} metalness={0.3} />
      </instancedMesh>

      {quality === 'low' ? null : <Haces Wm={Wm} Dm={Dm} H={H} trussY={trussY} />}
      <Siluetas H={H} Dm={Dm} />
    </group>
  );
}
