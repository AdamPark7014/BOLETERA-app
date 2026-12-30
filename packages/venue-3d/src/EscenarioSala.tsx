'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AspectoRecinto } from './aspectoSala';
import { BOCA_FONDO, BocaEscena } from './BocaEscena';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trussTexture, type StagePose } from './ConcertStage';
import { ESCENARIO2 } from './arte/escenario2';
import { AtmosferaEscenario } from './AtmosferaEscenario';
import { Musicos, lugaresMusicos } from './Musicos';
import type { ElencoTipo, RecintoTipo } from './elencoCategoria';
import type { RenderQuality } from './quality';
import { conResplandor } from './materiales';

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
  /**
   * Texto que se ve SOLO mientras el arte no llega (p. ej. el nombre del artista): la pantalla nunca queda negra
   * esperando la foto. Cuando el arte carga, desaparece (a diferencia de `titulo`, que se queda encima).
   */
  espera?: string;
};

const ASPECTO = 2.4;
const TEX_W = 1536;
const TEX_H = Math.round(TEX_W / ASPECTO);

/**
 * Cómo se reparte el escenario (en metros, marco local del escenario: x a lo ancho, y arriba, z hacia el público, origen al centro de la tarima).
 * Una sala (auditorio, teatro) lleva ciclorama, telones y la pantalla al fondo; una arena, un muro de video más ancho y alto, dos pantallas de
 * apoyo y una armadura abierta, sin telones.
 */
function disposicion(tipo: RecintoTipo, Wm: number, Dm: number, H: number) {
  const zFondo = -Dm / 2;
  if (tipo === 'arena') {
    const pantallaW = Math.min(Wm * 0.6, 17);
    const pantallaH = pantallaW / ASPECTO;
    const pantallaY = H + 2.4 + pantallaH / 2;
    return {
      zFondo,
      pantallaW,
      pantallaH,
      pantallaY,
      pantallaZ: zFondo + 1.0,
      trussY: H + 2.4 + pantallaH + 1.5,
    };
  }
  const pantallaW = Wm * 0.7;
  const pantallaH = pantallaW / ASPECTO;
  const pantallaY = H + 3.3 + pantallaH / 2;
  return {
    zFondo,
    pantallaW,
    pantallaH,
    pantallaY,
    pantallaZ: zFondo + 1.6,
    trussY: H + 3.3 + pantallaH + 1.5,
  };
}

/**
 * Dónde queda la pantalla del escenario en el mundo (centro y ancho, en unidades del mundo): hacia ahí mira la cámara desde un asiento, y
 * con su ancho se elige el campo de visión para que se vea completa.
 */
export function pantallaMundo(
  pose: StagePose | undefined,
  z: number,
  metro: number,
  tipo: RecintoTipo = 'sala'
) {
  const Wm = Math.max(6, (pose?.width ?? 8.4) / metro);
  const Dm = Math.max(4, (pose?.depth ?? 3.1) / metro);
  const H = Math.max(0.3, (pose?.height ?? 1.2 * metro) / metro);
  const d = disposicion(tipo, Wm, Dm, H);
  const rot = pose?.rotation ?? 0;
  return {
    x: (pose?.x ?? 0) + Math.sin(rot) * d.pantallaZ * metro,
    y: (pose?.y ?? 0) + d.pantallaY * metro,
    z: (pose?.z ?? z) + Math.cos(rot) * d.pantallaZ * metro,
    ancho: d.pantallaW * metro,
    /** Giro del escenario sobre el eje vertical (su eje x, en el mundo, es (cos, 0, −sin)). */
    giro: rot,
    /** Altura (y del mundo) de lo más alto del escenario: la armadura de luces y medio metro más. La vista general la deja entera en el cuadro. */
    arriba: (pose?.y ?? 0) + (d.trussY + 0.5) * metro,
  };
}

function oscurecer(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function dibujarPantalla(
  g: CanvasRenderingContext2D,
  p: PantallaEscenario | undefined,
  img: HTMLImageElement | null
) {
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
  const titulo = p?.titulo?.trim() || (img && img.naturalWidth > 0 ? '' : p?.espera?.trim());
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
  const clave = `${p?.url ?? ''}|${p?.foco?.join(',') ?? ''}|${p?.titulo ?? ''}|${p?.subtitulo ?? ''}|${p?.color ?? ''}|${p?.espera ?? ''}`;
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
  // Noche de concierto: casi negro arriba, un halo azul violeta detrás de los músicos y pliegues de tela (una pared lisa se ve de cartón).
  const d = g.createLinearGradient(0, 0, 0, 256);
  d.addColorStop(0, '#04060f');
  d.addColorStop(0.35, '#080d24');
  d.addColorStop(0.7, '#0e1746');
  d.addColorStop(1, '#141c50');
  g.fillStyle = d;
  g.fillRect(0, 0, 256, 256);
  const baño = g.createRadialGradient(128, 226, 4, 128, 226, 130);
  baño.addColorStop(0, 'rgba(120,110,255,0.55)');
  baño.addColorStop(0.45, 'rgba(70,70,200,0.22)');
  baño.addColorStop(1, 'rgba(20,30,110,0)');
  g.fillStyle = baño;
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x++) {
    const v =
      Math.sin((x / 256) * Math.PI * 2 * 23) * 0.6 + Math.sin((x / 256) * Math.PI * 2 * 57) * 0.4;
    g.fillStyle = v > 0 ? `rgba(130,150,255,${v * 0.07})` : `rgba(0,0,0,${-v * 0.3})`;
    g.fillRect(x, 0, 1, 256);
  }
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
    const l = 12 + v * 24;
    g.fillStyle = `hsl(222, 54%, ${l}%)`;
    g.fillRect(x, 0, 1, 64);
  }
  // Cae en sombra hacia el techo y hacia el piso (el telón no es una cinta de un solo color).
  const alto = g.createLinearGradient(0, 0, 0, 64);
  alto.addColorStop(0, 'rgba(0,0,0,0.6)');
  alto.addColorStop(0.35, 'rgba(0,0,0,0.05)');
  alto.addColorStop(0.8, 'rgba(0,0,0,0.0)');
  alto.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = alto;
  g.fillRect(0, 0, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

const _cache = new Map<string, THREE.Texture>();
function texturaUri(uri: string): THREE.Texture {
  let t = _cache.get(uri);
  if (!t) {
    t = new THREE.TextureLoader().load(uri);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    _cache.set(uri, t);
  }
  return t;
}

/**
 * Piso de la tarima horneado en Blender (la sala sin gente ni pantalla): su luz, los charcos de los focos y los reflejos ya vienen en la
 * textura (planta de 20.4 x 14.4 m estirada al escenario). Sin luces del visor encima: es lo que se vería en la foto.
 */
function PisoHorneado({
  Wm,
  Dm,
  H,
  sentado,
  vacio,
}: {
  Wm: number;
  Dm: number;
  H: number;
  sentado: boolean;
  vacio: boolean;
}) {
  const P = ESCENARIO2.piso;
  const uri = vacio
    ? ((sentado ? P.sv : P.gv) ?? P.gv ?? P.sv ?? (sentado ? P.s : P.g))
    : ((sentado ? P.s : P.g) ?? P.g ?? P.s);
  const tex = useMemo(
    () => (uri && typeof document !== 'undefined' ? texturaUri(uri) : null),
    [uri]
  );
  if (!tex) return null;
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, H + 0.004, 0]}>
      <planeGeometry args={[Wm, Dm]} />
      <meshBasicMaterial map={tex} color={[1.34, 1.34, 1.62]} toneMapped={false} />
    </mesh>
  );
}

const vertexElenco = /* glsl */ `
  attribute vec3 aCentro;
  uniform vec3 uCamLocal;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // Cartulina vertical que gira sobre su eje hacia la cámara (en el espacio del escenario): position.x es el ancho, position.y la altura.
    vec2 d = uCamLocal.xz - aCentro.xz;
    float yaw = atan(d.x, d.y);
    vec3 derecha = vec3(cos(yaw), 0.0, -sin(yaw));
    vec3 p = aCentro + derecha * position.x + vec3(0.0, position.y, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const fragmentElenco = /* glsl */ `
  uniform sampler2D uMapa;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uMapa, vUv);
    if (t.a < 0.5) discard;
    gl_FragColor = vec4(t.rgb, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * Elenco horneado en Blender: cantante, bajista, guitarrista y pianista con su piano como recortes con transparencia ya iluminados
 * (uno para la vista general y otro para sentado). Los cuatro van en UNA malla y una textura: cada recorte es una cartulina vertical que
 * gira hacia la cámara sobre su eje (en el sombreador), así que son una sola llamada de dibujo y ~16 vértices (antes eran siluetas de
 * ~1,500 triángulos).
 */
function ElencoHorneado({
  Wm,
  Dm,
  H,
  sentado,
  elenco,
  tipo,
}: {
  Wm: number;
  Dm: number;
  H: number;
  sentado: boolean;
  elenco: ElencoTipo;
  tipo: RecintoTipo;
}) {
  const set =
    (sentado ? ESCENARIO2.elenco.s : ESCENARIO2.elenco.g) ??
    ESCENARIO2.elenco.g ??
    ESCENARIO2.elenco.s;
  const clave = `${elenco}|${tipo}`;
  const grupo = useRef<THREE.Group>(null);
  const _c = useMemo(() => new THREE.Vector3(), []);
  const { geo, mat } = useMemo(() => {
    if (!set || typeof document === 'undefined') return { geo: null, mat: null };
    const pos: number[] = [];
    const centro: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const zFondo = -Dm / 2;
    // Quién sale y dónde: música en sala = el elenco como se hornéo; música en arena = tres músicos repartidos en la tarima ancha (el piano no);
    // comedia = micrófono y banco al frente al centro; lo demás, nada.
    const piezas: [string, { x: number; z: number }][] = [];
    const todas = set.piezas;
    if (elenco === 'musica' && tipo === 'sala') {
      for (const n of Object.keys(todas))
        if (n !== 'micro') piezas.push([n, { x: todas[n]!.x, z: todas[n]!.z }]);
    } else if (elenco === 'musica') {
      const lugar: Record<string, { x: number; z: number }> = {
        cantante: { x: 0, z: 0.66 },
        guitarrista: { x: -0.3, z: 0.56 },
        bajista: { x: 0.3, z: 0.56 },
      };
      for (const n of Object.keys(lugar)) if (todas[n]) piezas.push([n, lugar[n]!]);
    }
    // Comedia: el banco y el micrófono ya no son un recorte (las patas finas salían translúcidas): son piezas de verdad, ver `BancoYMicro`.
    if (piezas.length === 0) return { geo: null, mat: null };
    piezas.forEach(([nombre, lugarPieza], i) => {
      const d = todas[nombre]!;
      const cx = lugarPieza.x * (Wm / 2);
      const cy = H + (0.5 - d.pieV) * d.alto + 0.004;
      const cz = zFondo + lugarPieza.z * Dm;
      const w = d.ancho / 2;
      const h = d.alto / 2;
      for (const [sx, sy, u, v] of [
        [-1, -1, d.u0, d.v0],
        [1, -1, d.u1, d.v0],
        [1, 1, d.u1, d.v1],
        [-1, 1, d.u0, d.v1],
      ] as const) {
        pos.push(sx * w, sy * h, 0);
        centro.push(cx, cy, cz);
        uv.push(u, v);
      }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCentro', new THREE.Float32BufferAttribute(centro, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uMapa: { value: texturaUri(set.uri) },
        uCamLocal: { value: new THREE.Vector3(0, 5, 40) },
      },
      vertexShader: vertexElenco,
      fragmentShader: fragmentElenco,
      side: THREE.DoubleSide,
    });
    return { geo: g, mat: m };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, Wm, Dm, H, clave]);
  useEffect(
    () => () => {
      geo?.dispose();
      mat?.dispose();
    },
    [geo, mat]
  );
  useFrame(({ camera }) => {
    const g = grupo.current;
    if (!g || !mat) return;
    g.updateWorldMatrix(true, false);
    mat.uniforms.uCamLocal!.value.copy(g.worldToLocal(_c.copy(camera.position)));
  });
  return (
    <group ref={grupo}>
      {geo && mat ? (
        <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={2} />
      ) : null}
      {elenco === 'comedia' && set?.piezas.micro ? (
        <BancoYMicro x={0} y={H + 0.004} z={-Dm / 2 + 0.62 * Dm} />
      ) : null}
    </group>
  );
}

/**
 * Banco alto y micrófono de pie de comedia, con geometría de verdad (opacos, sin recortes con transparencia): patas de metal, asiento de
 * cuero oscuro, aro para los pies, base, varilla, pinza y cápsula. ~450 triángulos en una sola malla con color por vértice.
 */
function BancoYMicro({ x, y, z }: { x: number; y: number; z: number }) {
  const geo = useMemo(() => {
    const partes: THREE.BufferGeometry[] = [];
    const pintar = (g: THREE.BufferGeometry, hex: string, ao = 1) => {
      const c = new THREE.Color(hex);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r * ao;
        col[i * 3 + 1] = c.g * ao;
        col[i * 3 + 2] = c.b * ao;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      partes.push(g.index ? g.toNonIndexed() : g);
    };
    // Banco (a la izquierda del micrófono).
    const bx = -0.3;
    const asiento = new THREE.CylinderGeometry(0.19, 0.17, 0.06, 20);
    asiento.translate(bx, 0.76, 0);
    pintar(asiento, '#4a3028');
    const tapa = new THREE.CylinderGeometry(0.17, 0.17, 0.012, 20);
    tapa.translate(bx, 0.795, 0);
    pintar(tapa, '#2a1b17');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const pata = new THREE.CylinderGeometry(0.014, 0.017, 0.75, 8);
      pata.translate(0, 0.375, 0);
      pata.rotateZ(Math.sin(a) * 0.07);
      pata.rotateX(-Math.cos(a) * 0.07);
      pata.translate(bx + Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13);
      pintar(pata, '#4a4c56');
    }
    const aro = new THREE.TorusGeometry(0.15, 0.011, 6, 20);
    aro.rotateX(Math.PI / 2);
    aro.translate(bx, 0.3, 0);
    pintar(aro, '#4a4c56');
    // Micrófono de pie (a la derecha).
    const mx = 0.36;
    const base = new THREE.CylinderGeometry(0.17, 0.19, 0.03, 20);
    base.translate(mx, 0.015, 0);
    pintar(base, '#2c2e35');
    const varilla = new THREE.CylinderGeometry(0.013, 0.016, 1.46, 10);
    varilla.translate(mx, 0.03 + 0.73, 0);
    pintar(varilla, '#6c6f7a');
    const tubo = new THREE.CylinderGeometry(0.009, 0.012, 0.3, 8);
    tubo.translate(mx, 1.49 + 0.15, 0);
    pintar(tubo, '#6c6f7a');
    const pinza = new THREE.CylinderGeometry(0.02, 0.02, 0.08, 10);
    pinza.translate(mx, 1.72, 0);
    pintar(pinza, '#1b1c21');
    const capsula = new THREE.SphereGeometry(0.035, 12, 10);
    capsula.scale(1, 1.25, 1);
    capsula.translate(mx, 1.8, 0);
    pintar(capsula, '#c9ccd6');
    const g = mergeGeometries(partes)!;
    partes.forEach((q) => q.dispose());
    return g;
  }, []);
  const mat = useMemo(
    () =>
      conResplandor(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.42,
          metalness: 0.45,
          emissive: '#1a1c28',
        }),
        { resplandor: 1.2 }
      ),
    []
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat]
  );
  return <mesh geometry={geo} material={mat} position={[x, y, z]} frustumCulled={false} />;
}

/** Varias cajas con el mismo material, en una sola geometría (una llamada de dibujo en lugar de una por caja). */
function cajasUnidas(
  cajas: { tam: [number, number, number]; pos: [number, number, number]; torre?: number }[]
): THREE.BufferGeometry {
  const partes = cajas.map((c) => {
    const g = new THREE.BoxGeometry(c.tam[0], c.tam[1], c.tam[2]);
    if (c.torre) {
      // Torre parada: la celosía corre a lo alto. Con las medidas de una viga acostada se apretaba y quedaban hilos colgando.
      const uv = g.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * c.torre, uv.getX(i));
    }
    g.translate(c.pos[0], c.pos[1], c.pos[2]);
    return g;
  });
  const m = mergeGeometries(partes)!;
  partes.forEach((g) => g.dispose());
  return m;
}

/**
 * Escenario del dibujo realista. Sala (auditorio, teatro): tarima oscura, ciclorama y telones azules, pantalla grande con el arte del evento,
 * vigas con focos y haces blancos. Arena: tarima ancha y abierta, muro de video con el arte, dos pantallas de apoyo en ángulo, armadura de
 * vigas con focos y haces, sin telones ni ciclorama. En los dos, el piso va horneado en Blender y el elenco (según el tipo de evento)
 * como recortes ya iluminados. Solo del dibujo realista; el de siempre sigue siendo `ConcertStage`.
 */
export function EscenarioSala({
  animar = true,
  pose,
  z,
  metro,
  pantalla,
  quality,
  techo,
  sentado = false,
  tipo = 'sala',
  elenco = 'ninguno',
  aspecto,
  muro,
}: {
  /** Colores del recinto real: telón y muro de la boca de escena. */
  aspecto?: AspectoRecinto;
  /** Muro a cada lado del centro del escenario (unidades del mundo). Solo con `aspecto.wall`. */
  muro?: { izq: number; der: number } | null;
  /** Altura del techo de la sala (unidades del mundo, sobre el piso): el ciclorama y los telones llegan hasta ahí. */
  techo: number;
  pose?: StagePose;
  z: number;
  metro: number;
  pantalla?: PantallaEscenario;
  quality: RenderQuality;
  /** Vista desde un asiento: usa el piso y el elenco horneados para esa altura de cámara. */
  sentado?: boolean;
  /** Sala o arena: cambia el escenario completo (ver arriba). */
  tipo?: RecintoTipo;
  /** Quién sale: música, comedia o nadie (escenario vacío con su luz). Ver `elencoDeCategoria`. */
  elenco?: ElencoTipo;
  /** Falso con movimiento reducido: la luz del escenario queda quieta. */
  animar?: boolean;
}) {
  const Wm = Math.max(6, (pose?.width ?? 8.4) / metro);
  const Dm = Math.max(4, (pose?.depth ?? 3.1) / metro);
  const H = Math.max(0.3, (pose?.height ?? 1.2 * metro) / metro);
  const px = pose?.x ?? 0;
  const py = pose?.y ?? 0;
  const pz = pose?.z ?? z;
  const rotY = pose?.rotation ?? 0;
  const arena = tipo === 'arena';
  const { zFondo, pantallaW, pantallaH, pantallaY, pantallaZ, trussY } = disposicion(
    tipo,
    Wm,
    Dm,
    H
  );
  const altoCiclo = Math.max(trussY + 2, (techo - py) / metro - H);
  const tex = usePantalla(pantalla);
  const conArte = Boolean(pantalla?.url);
  // Dónde toca cada músico: al cantante le cae el seguidor y a los demás un charco de color.
  const lugares = useMemo(
    () => (elenco === 'musica' ? lugaresMusicos(Wm, Dm, arena) : null),
    [elenco, arena, Wm, Dm]
  );
  const cantante = lugares?.[0] ?? null;
  const charcos = useMemo(() => lugares?.slice(1), [lugares]);
  const ciclorama = useMemo(() => (arena ? null : texturaCiclorama()), [arena]);
  // Con el aspecto real el fondo del escenario va casi negro, como en las fotos; el azul era de la sala inventada.
  const fondoNegro = '#0b0b10';
  const conBoca = !arena && Boolean(aspecto?.wall && muro && muro.izq > 0);
  const telon = useMemo(() => {
    if (arena) return null;
    const t = texturaTelon();
    if (t) t.repeat.set(3, 1);
    return t;
  }, [arena]);
  const celosia = useMemo(() => {
    const t = trussTexture()?.clone();
    if (t) {
      t.needsUpdate = true;
      t.repeat.set(Math.round(Wm * 0.9), 1);
    }
    return t;
  }, [Wm]);
  // Pantallas de apoyo de la arena: la misma textura del arte, un tramo vertical de la foto (clon: comparte la imagen en la GPU).
  const texAlas = useMemo(() => {
    if (!arena || !tex) return null;
    const t = tex.clone();
    // Solo con título no hay arte que repetir a los lados: se toma la orilla lisa, no un pedazo de letras.
    t.repeat.set(conArte ? 0.2 : 0.05, 1);
    t.offset.set(conArte ? 0.66 : 0.01, 0);
    t.needsUpdate = true;
    return t;
  }, [arena, tex, conArte]);
  // Telones, filos de la pantalla y vigas: cada juego comparte material, así que va en una sola geometría.
  const telones = useMemo(
    () =>
      arena
        ? null
        : cajasUnidas(
            [-1, 1].map((lado) => ({
              tam: [3.2, altoCiclo, 0.6],
              pos: [lado * (Wm / 2 + 1.5), H + altoCiclo / 2, zFondo + Dm * 0.3],
            }))
          ),
    [arena, Wm, Dm, H, altoCiclo, zFondo]
  );
  const filos = useMemo(
    () =>
      cajasUnidas(
        [-1, 1].map((sg) => ({
          tam: [pantallaW + 0.2, 0.05, 0.1],
          pos: [0, pantallaY + sg * (pantallaH / 2 + 0.1), pantallaZ],
        }))
      ),
    [pantallaW, pantallaH, pantallaY, pantallaZ]
  );
  // Arena vista desde arriba: la viga de adelante pegada al muro de video (si no, desde el aire cruza la pantalla por la mitad).
  const zDelante = zFondo + 2.8;
  const vigas = useMemo(() => {
    if (arena) {
      // Armadura abierta sobre la tarima: dos vigas a lo ancho, dos a lo hondo y cuatro torres en las esquinas.
      const ancho = Wm * 1.08;
      const alto = trussY - H;
      const cajas: Parameters<typeof cajasUnidas>[0] = [
        { tam: [ancho, 0.6, 0.6], pos: [0, trussY, zDelante] },
        { tam: [ancho, 0.6, 0.6], pos: [0, trussY - 0.5, zFondo + 0.5] },
        { tam: [0.6, 0.6, zDelante - zFondo], pos: [-ancho / 2, trussY, (zDelante + zFondo) / 2] },
        { tam: [0.6, 0.6, zDelante - zFondo], pos: [ancho / 2, trussY, (zDelante + zFondo) / 2] },
      ];
      for (const sx of [-1, 1]) {
        for (const zz of [zDelante, zFondo + 0.5])
          cajas.push({
            tam: [0.7, alto, 0.7],
            pos: [sx * (ancho / 2), H + alto / 2, zz],
            torre: alto / ancho,
          });
      }
      return cajasUnidas(cajas);
    }
    return cajasUnidas(
      [Dm * 0.3, zFondo + Dm * 0.15].map((zz, i) => ({
        tam: [Wm * 1.3, 0.55, 0.55],
        pos: [0, trussY - i * 0.4, zz],
      }))
    );
  }, [arena, Wm, Dm, H, trussY, zFondo, zDelante]);
  useEffect(
    () => () => {
      telones?.dispose();
      filos.dispose();
      vigas.dispose();
    },
    [telones, filos, vigas]
  );
  const focos = useRef<THREE.InstancedMesh>(null);
  const nFocos = arena ? 26 : 14;
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const m = focos.current;
    if (m) {
      for (let i = 0; i < nFocos; i++) {
        const f = (i + 0.5) / nFocos - 0.5;
        // Arena: la mitad de los focos cuelga de la viga de adelante y la otra de la de atrás.
        const delante = !arena || i % 2 === 0;
        o.position.set(
          f * Wm * (arena ? 1.0 : 1.2),
          trussY - (delante ? 0.62 : 1.12),
          delante ? (arena ? zDelante : Dm * 0.3) : zFondo + 0.5
        );
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    }
  }, [Wm, Dm, H, trussY, zFondo, arena, nFocos, zDelante]);

  const alaW = 3.0;
  const alaH = pantallaH * 1.18;

  return (
    <group position={[px, py, pz]} rotation={[0, rotY, 0]} scale={metro}>
      {/* Tarima: negro azulado pulido; el canto lleva una línea cálida (en arena, blanca fría). */}
      <mesh position={[0, H / 2, 0]}>
        <boxGeometry args={[Wm, H, Dm]} />
        <meshLambertMaterial color="#0a0d18" />
      </mesh>
      <mesh position={[0, H - 0.06, Dm / 2 + 0.02]}>
        <boxGeometry args={[Wm, 0.05, 0.03]} />
        <meshStandardMaterial
          color="#000"
          emissive={arena ? '#cfe0ff' : '#ff9f45'}
          emissiveIntensity={arena ? 0.9 : 0.85}
          toneMapped={false}
        />
      </mesh>
      <PisoHorneado Wm={Wm} Dm={Dm} H={H} sentado={sentado} vacio />

      {/* Ciclorama y telones (solo en sala). */}
      {arena ? null : (
        <>
          <mesh position={[0, H + altoCiclo / 2, zFondo + 0.2]}>
            <planeGeometry args={[Wm * 2.1, altoCiclo]} />
            {conBoca ? (
              <meshBasicMaterial color={fondoNegro} />
            ) : (
              <meshBasicMaterial map={ciclorama ?? undefined} color="#e4e8fa" />
            )}
          </mesh>
          {telones && !conBoca ? (
            <mesh geometry={telones}>
              <meshStandardMaterial
                map={telon ?? undefined}
                color="#ffffff"
                roughness={0.9}
                emissive="#101f55"
                emissiveIntensity={0.3}
              />
            </mesh>
          ) : null}
        </>
      )}

      {conBoca && aspecto && muro ? (
        <BocaEscena
          aspecto={aspecto}
          Wm={Wm}
          z={Dm * BOCA_FONDO}
          piso={H}
          dintel={trussY + 1.4}
          techo={(techo - py) / metro}
          izq={muro.izq / metro}
          der={muro.der / metro}
        />
      ) : null}

      {/* Pantalla: el arte del evento, sin deformarlo, con un filo dorado fino arriba y abajo. */}
      <mesh position={[0, pantallaY, pantallaZ - 0.1]}>
        <boxGeometry args={[pantallaW + 0.2, pantallaH + 0.2, 0.18]} />
        <meshStandardMaterial color="#05060a" roughness={0.6} />
      </mesh>
      {/* Con `transparent` y `renderOrder` se pinta encima de la luz: los haces no deslavan la cara del artista. */}
      <mesh
        position={[0, pantallaY, pantallaZ]}
        renderOrder={4.5}
        userData={{ treatAsOpaque: true }}
      >
        <planeGeometry args={[pantallaW, pantallaH]} />
        <meshBasicMaterial map={tex ?? undefined} color="#f2f2f2" toneMapped={false} transparent />
      </mesh>
      <mesh geometry={filos}>
        <meshStandardMaterial
          color="#000"
          emissive="#d9b56a"
          emissiveIntensity={0.9}
          toneMapped={false}
        />
      </mesh>
      {/* Arena: dos pantallas de apoyo a los lados del muro, abiertas hacia el público. */}
      {arena
        ? [-1, 1].map((lado) => (
            <group
              key={lado}
              position={[lado * (pantallaW / 2 + alaW / 2 + 0.9), pantallaY, pantallaZ + 0.5]}
              rotation={[0, -lado * 0.3, 0]}
            >
              <mesh position={[0, 0, -0.06]}>
                <boxGeometry args={[alaW + 0.16, alaH + 0.16, 0.12]} />
                <meshStandardMaterial color="#05060a" roughness={0.6} />
              </mesh>
              <mesh>
                <planeGeometry args={[alaW, alaH]} />
                <meshBasicMaterial
                  map={texAlas ?? tex ?? undefined}
                  color="#e8e8e8"
                  toneMapped={false}
                />
              </mesh>
            </group>
          ))
        : null}

      {/* Vigas con focos. */}
      <mesh geometry={vigas}>
        <meshStandardMaterial
          color="#8d95a8"
          metalness={0.35}
          roughness={0.5}
          emissive="#2a3f7a"
          emissiveIntensity={0.55}
          alphaMap={celosia ?? undefined}
          alphaTest={0.5}
          side={THREE.DoubleSide}
        />
      </mesh>
      <instancedMesh ref={focos} args={[undefined, undefined, nFocos]}>
        <boxGeometry args={[0.32, 0.34, 0.32]} />
        <meshStandardMaterial
          color="#2b2f3b"
          roughness={0.55}
          metalness={0.3}
          emissive="#1c2a55"
          emissiveIntensity={0.4}
        />
      </instancedMesh>

      {/* En un recinto chico (tarima de menos de 12 m) los haces y la bruma se leían como barras sueltas: solo van en tarimas de verdad. */}
      {Wm < 12 ? null : (
        <AtmosferaEscenario
          Wm={Wm}
          Dm={Dm}
          H={H}
          trussY={trussY}
          pantallaW={pantallaW}
          pantallaH={pantallaH}
          pantallaZ={pantallaZ}
          pantalla={tex}
          sala={!arena}
          cantante={cantante}
          charcos={charcos}
          quality={quality}
          animar={animar}
        />
      )}
      {elenco === 'musica' ? (
        <Musicos Wm={Wm} Dm={Dm} H={H} arena={arena} pisoY={py + H * metro} metro={metro} />
      ) : (
        <ElencoHorneado Wm={Wm} Dm={Dm} H={H} sentado={sentado} elenco={elenco} tipo={tipo} />
      )}
    </group>
  );
}
