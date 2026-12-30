'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { butacaAlta, butacaBaja, butacaMedia } from './butaca';
import { conResplandor, hashId, normalTela } from './materiales';
import { seatInstanceColor, type SeatLook } from './InstancedSeats';

/** Distancias (en metros) a las que cambia el detalle. */
const CERCA_M = 15;
const MEDIA_M = 48;

/** Tapiz de fábrica del recinto: vino para teatro y concierto, azul noche para arenas y deportes. */
export type TapizBase = 'vino' | 'azul';
const BASES: Record<TapizBase, string> = { vino: '#5a1226', azul: '#1b2e52' };

const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _o = new THREE.Object3D();
const _zona = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };
/** El tapiz de teatro es un solo rojo vino, en la vista general y desde el asiento: solo cambia cuánta luz recibe (nunca el tono). */
const VINO = '#801529';
const _vinoSombra = new THREE.Color('#2a0a10');
const _reboteTinte = new THREE.Color('#ff9a86');

/** Vendida: lleva a alguien sentado (el público la dibuja aparte). Apartada o bloqueada: el asiento queda plegado y más oscuro. */
const plegada = (s: LaidOutSeat) =>
  s.status === 'held' || s.status === 'blocked' || Boolean(s.visibility?.blocked);
const ocupado = (s: LaidOutSeat) => s.status === 'sold' || plegada(s);
const deshabilitado = (s: LaidOutSeat) =>
  ocupado(s) || s.status === 'blocked' || Boolean(s.visibility?.blocked);

/**
 * Del color de la zona al del tapiz. La butaca es una sola, la de fábrica del recinto: la zona se comunica con un velo leve
 * sobre ese tapiz (y con el filo de color de cada escalón y la etiqueta), no pintando la butaca de naranja.
 *  - libre: tapiz de fábrica con 20 % del tono de su zona;
 *  - ocupada: la misma butaca, con el asiento plegado (otra malla) y 45 % menos luz;
 *  - elegida: champaña (y se ilumina aparte).
 */
function tapizar(
  c: THREE.Color,
  base: TapizBase,
  ocupada: boolean,
  elegida: boolean,
  oscura = false,
  vivo = false,
  rebote = 0,
  penumbra = false,
  tela?: string
) {
  if (elegida) {
    c.set('#f1dba6');
    return;
  }
  _zona.copy(c);
  c.set(tela ?? BASES[base]);
  // El velo de zona es de tono, no de brillo: se desatura para que el tapiz siga siendo vino (o azul) y no se vuelva terracota.
  _zona.getHSL(_hsl);
  _zona.setHSL(_hsl.h, _hsl.s * 0.55, Math.min(_hsl.l, 0.5));
  c.lerp(_zona, 0.14);
  if (oscura && vivo) {
    // Vista general: rojo vino de butaca de teatro (el mismo que desde el asiento), con un velo apenas del tono de la zona. En una arena
    // de concierto la luz del escenario baja con la distancia (`rebote`): las butacas lejanas quedan en la misma penumbra que la pista.
    c.set(tela ?? VINO);
    // Sobre un tapiz gris o negro hasta un velo leve se leía verde o café: con el color real, la zona la dicen el filo y el letrero.
    if (!tela) c.lerp(_zona, 0.06);
    if (penumbra) c.multiplyScalar(0.1 + 0.9 * rebote);
  } else if (oscura) {
    // Desde un asiento: tapiz vino oscuro; la luz rebotada del escenario (rebote 0..1, según qué tan cerca de la tarima está la butaca)
    // lo levanta hacia un vino medio con un velo del azul de la tarima, y el canto de arriba recibe más.
    c.set(tela ?? VINO);
    c.multiplyScalar(0.2 + 0.8 * rebote);
    if (!tela) c.lerp(_vinoSombra, 0.1 * (1 - rebote));
    c.lerp(_reboteTinte, 0.05 * rebote);
  }
  if (ocupada) c.multiplyScalar(0.55);
}

/**
 * Sombra entre filas, horneada en el sombreador con la altura local: el asiento y la parte baja del respaldo quedan a la sombra de la
 * fila de atrás y de la propia butaca; solo el cabecero recibe de lleno la luz de la sala. Sin triángulos ni texturas de más.
 */
function conSombraDeFila(mat: THREE.MeshLambertMaterial) {
  const previo = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    previo.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb *= mix(0.5, 1.08, smoothstep(0.34, 1.02, vLP.y));`
      );
  };
  const llave = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => llave() + '-fila';
}

/**
 * Borde de arriba del respaldo iluminado (en el sombreador, con la posición local de la butaca: no suma triángulos). El respaldo queda
 * oscuro y solo su canto de arriba recibe la luz del escenario, un tono malva tenue, como en el render de Blender. Se apaga de lejos
 * (por el ancho de píxel) para no dibujar un hilo en cada butaca de la sala.
 */
function conBordeIluminado(mat: THREE.MeshLambertMaterial) {
  // Usa la posición local (`vLP`) que ya declara `conSombraDeFila`: aplíquese después de ella.
  const previo = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    previo.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // De cerca el respaldo de enfrente era una placa lisa enorme: trama de tela y costuras de tapiz (una vertical al centro y una horizontal
  // en el cabecero, finas). Se apagan solas con la distancia (por el ancho de píxel) para no dibujar hilos en cada butaca de la sala.
  float wc = max(fwidth(vLP.y), fwidth(vLP.x));
  float cerca = 1.0 - smoothstep(0.012, 0.05, wc);
  float espalda = step(0.5, vLP.y);
  float cosV = 1.0 - smoothstep(0.0012, 0.0042, abs(vLP.x));
  float cosH = 1.0 - smoothstep(0.0012, 0.0042, abs(vLP.y - 0.93));
  float costura = max(cosV, cosH) * espalda * cerca;
  float trama = 0.5 + 0.5 * sin(vLP.x * 430.0) * sin(vLP.y * 430.0);
  diffuseColor.rgb *= 1.0 - 0.16 * cerca * trama;
  diffuseColor.rgb *= 1.0 - 0.42 * costura;
  // Tejido de butaca de teatro: rombos menudos apenas más claros (se apagan antes que la trama).
  vec2 q = vec2(vLP.x + vLP.y, vLP.x - vLP.y) * 30.0;
  float rombo = 1.0 - smoothstep(0.1, 0.24, length(fract(q) - 0.5));
  diffuseColor.rgb *= 1.0 + 0.3 * rombo * (1.0 - smoothstep(0.004, 0.012, wc));
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float w = max(fwidth(vLP.y), fwidth(vLP.x)) * 1.2;
  float fino = 1.0 - smoothstep(0.02, 0.09, w);
  float canto = smoothstep(1.036, 1.05, vLP.y) * step(0.6, vLP.y);
  totalEmissiveRadiance += vec3(0.34, 0.22, 0.38) * canto * fino * 0.16;
  // Terciopelo: de canto se aclara apenas su propio color (un brillo especular se lee como plástico).
  float felpa = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * felpa * fino * 0.18;
}`
      );
  };
  const llave = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => llave() + '-canto';
}

export type ButacasProps = {
  seats: LaidOutSeat[];
  /** Unidades del mundo por metro. */
  m: number;
  selectedIds: Set<string>;
  heatBySeat?: Map<string, string> | null;
  onToggleSeat?: (id: string) => void;
  onHoverSeat: (seat: LaidOutSeat | null) => void;
  focusIds?: ReadonlySet<string> | null;
  dimAmount?: number;
  look?: SeatLook;
  tapiz?: TapizBase;
  /** Color real del tapizado de este recinto (`#rrggbb`). Sin él, el de fábrica (`tapiz`). */
  tela?: string;
  /** Dibujo realista de sala a oscuras: tapiz oscuro (ciruela), tejido marcado y solo el canto de arriba del respaldo iluminado. */
  oscura?: boolean;
  /** Con `oscura`: en la vista general el tapiz es rojo vivo; desde un asiento (sin esto) es casi negro. */
  vivo?: boolean;
  /** Con `oscura` y sentado: dónde está la tarima (mundo) y qué tan lejos llega su luz rebotada en las butacas. */
  rebote?: { x: number; z: number; r: number } | null;
  /** Con `vivo` (vista general de una arena de concierto): `rebote` oscurece las butacas lejos del escenario, como a la pista. */
  penumbra?: boolean;
  /** Los colores de `heatBySeat` ya vienen pensados para la sala a oscuras (Precio por zona, Ocupación): solo se les da luz, sin aclararlos de más. */
  capaDirecta?: boolean;
  quality: 'low' | 'medium' | 'high';
  /** Estático: calcula una vez el detalle (para capturas y pruebas). */
  congelar?: boolean;
};

interface Cubeta {
  mesh: THREE.InstancedMesh;
  ids: Int32Array;
  n: number;
}

function nuevaCubeta(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  cap: number,
  centro: THREE.Vector3,
  radio: number
): Cubeta {
  const c = Math.max(1, cap);
  const mesh = new THREE.InstancedMesh(geo, mat, c);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere(centro.clone(), radio);
  mesh.boundingBox = new THREE.Box3().setFromCenterAndSize(
    centro,
    new THREE.Vector3(radio * 2, radio * 2, radio * 2)
  );
  return { mesh, ids: new Int32Array(c), n: 0 };
}

/**
 * Butacas con niveles de detalle por distancia y descarte por cuadro de vista. Una butaca cercana es una pieza con forma real
 * (respaldo curvo, cojín, brazos, tela con relieve); de lejos, dos cajas. Todo está instanciado: el costo por cuadro es el número
 * de llamadas de dibujo (≈ 8), no el de butacas.
 */
export function Butacas({
  seats,
  m,
  selectedIds,
  heatBySeat,
  onToggleSeat,
  onHoverSeat,
  focusIds = null,
  dimAmount = 0,
  look,
  tapiz = 'vino',
  tela,
  oscura = false,
  vivo = false,
  capaDirecta = false,
  rebote = null,
  penumbra = false,
  quality,
  congelar = false,
}: ButacasProps) {
  const real = useMemo(() => seats.filter((s) => !s.decorative), [seats]);
  const n = real.length;

  // Matrices fijas por butaca.
  const estatico = useMemo(() => {
    const mats = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      const s = real[i]!;
      _o.position.set(s.px, s.py, s.pz);
      _o.rotation.set(s.rotX ?? 0, s.rotY, s.rotZ ?? 0);
      _o.scale.set(m, m, m);
      _o.updateMatrix();
      _o.matrix.toArray(mats, i * 16);
    }
    return mats;
  }, [real, n, m]);

  const centro = useMemo(() => {
    const b = new THREE.Box3();
    for (const s of real) b.expandByPoint(_o.position.set(s.px, s.py, s.pz));
    const c = b.getCenter(new THREE.Vector3());
    const r = Math.max(1, b.getSize(new THREE.Vector3()).length() / 2 + 2);
    return { c, r };
  }, [real]);

  // Color de tapiz por butaca (se recalcula con selección, calor y enfoque).
  const colores = useMemo(() => {
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const s = real[i]!;
      const dim = focusIds && dimAmount > 0 && !focusIds.has(s.id) ? dimAmount : 0;
      const c = seatInstanceColor(s, selectedIds.has(s.id), heatBySeat?.get(s.id), look, dim);
      if (heatBySeat?.get(s.id) || dim > 0) {
        // Capas de datos y enfoque: se respeta el color pedido, solo que como tapiz (sin brillo de pintura).
        if (!selectedIds.has(s.id)) {
          if (oscura && capaDirecta) {
            // Ya viene con su color de zona (o champaña / apagado): la luz de la sala solo lo oscurece, así que se le da un poco más.
            c.getHSL(_hsl);
            c.setHSL(_hsl.h, _hsl.s, Math.min(0.86, _hsl.l * 1.12 + 0.03));
          } else if (oscura) {
            // Sala a oscuras: la luz se come el color de la capa (Precio, Ocupación, Vista) y se leía como lodo. Se sube el brillo y la
            // viveza para que cada zona se distinga igual que en el dibujo de siempre.
            c.getHSL(_hsl);
            c.setHSL(_hsl.h, Math.min(1, _hsl.s * 1.3), Math.min(0.72, _hsl.l * 1.55 + 0.06));
          } else c.multiplyScalar(0.8);
        }
      } else {
        let rb = 0;
        if (rebote && oscura && (!vivo || penumbra)) {
          const d = Math.hypot(s.px - rebote.x, s.pz - rebote.z) / Math.max(rebote.r, 1e-3);
          rb = Math.pow(Math.max(0, 1 - d), 1.3);
        }
        tapizar(c, tapiz, plegada(s), selectedIds.has(s.id), oscura, vivo, rb, penumbra, tela);
        if (!selectedIds.has(s.id))
          c.multiplyScalar(0.86 + 0.24 * ((hashId(s.id) >>> 11) % 100) * 0.01);
      }
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    return arr;
  }, [
    real,
    n,
    selectedIds,
    heatBySeat,
    focusIds,
    dimAmount,
    tapiz,
    tela,
    oscura,
    vivo,
    penumbra,
    capaDirecta,
    rebote,
    look?.taken,
    look?.selected,
    look?.dimTo,
  ]);

  // Materiales.
  const recursos = useMemo(() => {
    const normal = normalTela();
    // Trama fina: la tela real tiene hilos de ~2 mm; de lejos no se ve, de cerca es un grano sutil, no una cuadrícula.
    normal.repeat.set(9, 9);
    // Tela mate (Lambert: sin brillo especular ni reflejo del entorno, y más barato que el material físico).
    const base = { vertexColors: true } as const;
    const tapizMat = conResplandor(
      new THREE.MeshLambertMaterial({
        ...base,
        normalMap: normal,
        normalScale: oscura ? new THREE.Vector2(0.55, 0.55) : new THREE.Vector2(0.28, 0.28),
      })
    );
    conSombraDeFila(tapizMat);
    if (oscura) conBordeIluminado(tapizMat);
    const tapizSel = conResplandor(
      new THREE.MeshLambertMaterial({
        ...base,
        normalMap: normal,
        normalScale: new THREE.Vector2(0.2, 0.2),
        emissive: '#e8c887',
        emissiveIntensity: 0.55,
      })
    );
    const liso = conResplandor(new THREE.MeshLambertMaterial({ ...base }));
    conSombraDeFila(liso);
    const estructura = conResplandor(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#3a3c46',
        roughness: 0.75,
        metalness: 0.3,
      })
    );
    return { normal, tapizMat, tapizSel, liso, estructura };
  }, [oscura]);
  useEffect(
    () => () => {
      recursos.normal.dispose();
      recursos.tapizMat.dispose();
      recursos.tapizSel.dispose();
      recursos.liso.dispose();
      recursos.estructura.dispose();
    },
    [recursos]
  );

  // Mallas por nivel de detalle.
  const mallas = useMemo(() => {
    const alta = butacaAlta(false);
    const plegada = butacaAlta(true);
    const cerca = Math.min(n, quality === 'low' ? 1400 : 3200);
    const medio = Math.min(n, quality === 'low' ? 5000 : 9000);
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) =>
      nuevaCubeta(geo, mat, cap, centro.c, centro.r);
    return {
      altaTapiz: mk(alta.tapiz, recursos.tapizMat, cerca),
      altaPleg: mk(plegada.tapiz, recursos.tapizMat, cerca),
      altaEstructura: mk(alta.estructura, recursos.estructura, cerca),
      media: mk(butacaMedia(true), recursos.liso, medio),
      baja: mk(butacaBaja(), recursos.liso, n),
      selTapiz: mk(alta.tapiz, recursos.tapizSel, 64),
      selEstructura: mk(alta.estructura, recursos.estructura, 64),
    };
  }, [n, quality, centro, recursos]);
  useEffect(
    () => () => {
      for (const c of Object.values(mallas)) c.mesh.dispose();
    },
    [mallas]
  );

  const sucio = useRef(true);
  useLayoutEffect(() => {
    sucio.current = true;
  }, [estatico, colores, mallas, selectedIds]);

  const camUlt = useRef({ p: new THREE.Vector3(1e9, 0, 0), q: new THREE.Quaternion(), fov: 0 });
  const ultimoMs = useRef(0);

  const poner = (c: Cubeta, k: number, i: number) => {
    const o = k * 16;
    const a = c.mesh.instanceMatrix.array as Float32Array;
    const so = i * 16;
    for (let t = 0; t < 16; t++) a[o + t] = estatico[so + t]!;
    const ca = c.mesh.instanceColor!.array as Float32Array;
    ca[k * 3] = colores[i * 3]!;
    ca[k * 3 + 1] = colores[i * 3 + 1]!;
    ca[k * 3 + 2] = colores[i * 3 + 2]!;
    c.ids[k] = i;
  };

  const reordenar = (cam: THREE.Camera) => {
    const cercaM2 = CERCA_M * m * (CERCA_M * m);
    const mediaM2 = MEDIA_M * m * (MEDIA_M * m);
    cam.updateMatrixWorld();
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    const { altaTapiz, altaPleg, altaEstructura, media, baja, selTapiz, selEstructura } = mallas;
    let nA = 0;
    let nP = 0;
    let nM = 0;
    let nB = 0;
    let nS = 0;
    const capA = altaTapiz.mesh.instanceMatrix.count;
    const capM = media.mesh.instanceMatrix.count;
    const cx = cam.position.x;
    const cy = cam.position.y;
    const cz = cam.position.z;
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const x = estatico[o + 12]!;
      const y = estatico[o + 13]!;
      const z = estatico[o + 14]!;
      const s = real[i]!;
      _sphere.center.set(x, y + 0.5 * m, z);
      _sphere.radius = 0.9 * m;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      if (selectedIds.has(s.id) && nS < 64) {
        poner(selTapiz, nS, i);
        poner(selEstructura, nS, i);
        nS += 1;
        continue;
      }
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < cercaM2 && nA + nP < capA) {
        if (plegada(s)) {
          poner(altaPleg, nP, i);
          nP += 1;
        } else {
          poner(altaTapiz, nA, i);
          nA += 1;
        }
        // La estructura es la misma, plegada o no: se llena en el mismo orden.
        poner(altaEstructura, nA + nP - 1, i);
      } else if (d2 < mediaM2 && nM < capM) {
        poner(media, nM, i);
        nM += 1;
      } else {
        poner(baja, nB, i);
        nB += 1;
      }
    }
    for (const [c, k] of [
      [altaTapiz, nA],
      [altaPleg, nP],
      [altaEstructura, nA + nP],
      [media, nM],
      [baja, nB],
      [selTapiz, nS],
      [selEstructura, nS],
    ] as const) {
      c.mesh.count = k;
      c.n = k;
      c.mesh.instanceMatrix.needsUpdate = true;
      c.mesh.instanceColor!.needsUpdate = true;
    }
    if (typeof window !== 'undefined')
      (window as unknown as { __btButacas?: unknown }).__btButacas = {
        cerca: nA + nP,
        media: nM,
        lejos: nB,
      };
  };

  useFrame(({ camera: cam }) => {
    const u = camUlt.current;
    const persp = cam as THREE.PerspectiveCamera;
    const mov =
      u.p.distanceToSquared(cam.position) > (0.004 * m) ** 2 ||
      u.q.angleTo(cam.quaternion) > 0.002 ||
      Math.abs(u.fov - persp.fov) > 0.05;
    const ahora = performance.now();
    if (!sucio.current && (!mov || congelar)) return;
    // Mientras la cámara se mueve se reordena como mucho cada 60 ms.
    if (!sucio.current && ahora - ultimoMs.current < 60) return;
    ultimoMs.current = ahora;
    sucio.current = false;
    u.p.copy(cam.position);
    u.q.copy(cam.quaternion);
    u.fov = persp.fov;
    reordenar(cam);
  });

  // Toque y paso del puntero sobre las butacas cercanas y medias.
  const alClic = (cub: Cubeta) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    const k = e.instanceId;
    if (k == null || k < 0 || k >= cub.n) return;
    const s = real[cub.ids[k]!];
    if (!s || deshabilitado(s)) return;
    onToggleSeat?.(s.id);
  };
  const alSobre = (cub: Cubeta) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const k = e.instanceId;
    if (k == null || k < 0 || k >= cub.n) return;
    const s = real[cub.ids[k]!];
    if (!s || deshabilitado(s)) {
      onHoverSeat(null);
      return;
    }
    onHoverSeat(s);
    document.body.style.cursor = 'pointer';
  };
  const alSalir = () => {
    onHoverSeat(null);
    document.body.style.cursor = 'auto';
  };
  const sinRayo = () => null;

  const tocable = (c: Cubeta) => ({
    object: c.mesh,
    onClick: alClic(c),
    onPointerOver: alSobre(c),
    onPointerOut: alSalir,
  });
  return (
    <group>
      <primitive {...tocable(mallas.altaTapiz)} />
      <primitive object={mallas.altaPleg.mesh} raycast={sinRayo} />
      <primitive object={mallas.altaEstructura.mesh} raycast={sinRayo} />
      <primitive {...tocable(mallas.media)} />
      <primitive object={mallas.baja.mesh} raycast={sinRayo} />
      <primitive {...tocable(mallas.selTapiz)} />
      <primitive object={mallas.selEstructura.mesh} raycast={sinRayo} />
    </group>
  );
}
