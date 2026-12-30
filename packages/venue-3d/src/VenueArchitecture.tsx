'use client';

import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LaidOutSeat } from './bowlLayout';
import type { RenderQuality } from './quality';
import { conResplandor, maderaListones } from './materiales';
import { Rotulo } from './Rotulo';
import { TABLERO_M, texturaMuro, type AspectoRecinto } from './aspectoSala';

export type VenueBounds = {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  top: number;
};

/** Altura del techo de la sala realista: unos 4.8 m sobre la última fila (sala de teatro, no el cilindro alto de la maqueta). */
export function techoRealista(b: VenueBounds, metro: number): number {
  return b.top + 4.8 * metro;
}

/** Caja del recinto a partir de las butacas: el edificio se ajusta al plano real. */
export function venueBounds(seats: LaidOutSeat[], stage?: { x: number; z: number }): VenueBounds {
  if (seats.length === 0) return { cx: 0, cz: 0, rx: 9, rz: 9, top: 3 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let top = 0;
  for (const s of seats) {
    if (s.px < minX) minX = s.px;
    if (s.px > maxX) maxX = s.px;
    if (s.pz < minZ) minZ = s.pz;
    if (s.pz > maxZ) maxZ = s.pz;
    if (s.py > top) top = s.py;
  }
  if (stage) {
    minX = Math.min(minX, stage.x);
    maxX = Math.max(maxX, stage.x);
    minZ = Math.min(minZ, stage.z);
    maxZ = Math.max(maxZ, stage.z);
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 4);
  const pad = span * 0.07 + 0.4;
  return {
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    rx: (maxX - minX) / 2 + pad,
    rz: (maxZ - minZ) / 2 + pad,
    top: Math.max(top, 0.6),
  };
}

let _panelTex: THREE.CanvasTexture | null = null;
/** Paneles acústicos con ranuras verticales, hechos en el navegador (nada que descargar). */
function acousticPanelTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (_panelTex) return _panelTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#151417';
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    const shade = 18 + ((x / 16) % 3) * 3;
    g.fillStyle = `rgb(${shade},${shade - 1},${shade + 2})`;
    g.fillRect(x + 1, 0, 13, 256);
    g.fillStyle = '#08080a';
    g.fillRect(x + 14, 0, 2, 256);
  }
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(0, 126, 256, 4);
  _panelTex = new THREE.CanvasTexture(c);
  _panelTex.wrapS = THREE.RepeatWrapping;
  _panelTex.wrapT = THREE.RepeatWrapping;
  _panelTex.colorSpace = THREE.SRGBColorSpace;
  _panelTex.anisotropy = 4;
  return _panelTex;
}

let _floorFadeTex: THREE.CanvasTexture | null = null;
/**
 * Máscara radial del piso: opaco alrededor del recinto y transparente hacia la orilla. Sin ella el piso (un rectángulo
 * de 4×) termina en un borde recto que, con la cámara lejos (teléfono), se ve como una franja negra cortada.
 */
function floorFadeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (_floorFadeTex) return _floorFadeTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.34, '#ffffff');
  grad.addColorStop(0.97, '#000000');
  grad.addColorStop(1, '#000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  _floorFadeTex = new THREE.CanvasTexture(c);
  return _floorFadeTex;
}

let _floorEdgeTex: THREE.CanvasTexture | null = null;
/** Piso realista: opaco casi hasta el muro y se desvanece en la orilla (sin un borde duro de plato). */
function floorEdgeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (_floorEdgeTex) return _floorEdgeTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.8, '#ffffff');
  grad.addColorStop(0.985, '#000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  _floorEdgeTex = new THREE.CanvasTexture(c);
  return _floorEdgeTex;
}

let _ribbonTex: THREE.CanvasTexture | null = null;
/** Cinta LED perimetral con la marca, como las de las arenas. */
function ribbonTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (_ribbonTex) return _ribbonTex;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#1a1208');
  grad.addColorStop(0.5, '#3a2a10');
  grad.addColorStop(1, '#1a1208');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 64);
  g.font = '600 34px Georgia, "Times New Roman", serif';
  g.textBaseline = 'middle';
  g.fillStyle = '#E8CF98';
  for (let x = 24; x < 1024; x += 512) {
    g.fillText('Black Ticket', x, 33);
    g.fillStyle = '#C6A56D';
    g.fillText('◆', x + 220, 33);
    g.fillText('◆', x + 470, 33);
    g.fillStyle = '#E8CF98';
    g.font = '500 22px "Segoe UI", Roboto, sans-serif';
    g.fillText('BOLETOS OFICIALES', x + 262, 34);
    g.font = '600 34px Georgia, "Times New Roman", serif';
  }
  // Rejilla de píxeles: de cerca se ve que es pantalla.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 1024, 1);
  for (let x = 0; x < 1024; x += 4) g.fillRect(x, 0, 1, 64);
  _ribbonTex = new THREE.CanvasTexture(c);
  _ribbonTex.wrapS = THREE.RepeatWrapping;
  _ribbonTex.colorSpace = THREE.SRGBColorSpace;
  return _ribbonTex;
}

/** Quita del muro lo que queda detrás de un plano vertical. Va después de `conResplandor` (usa su posición de mundo, `vWP`). */
function cortarDetras<T extends THREE.Material>(
  mat: T,
  corte: { x: number; z: number; giro: number } | null
): T {
  if (!corte) return mat;
  const previo = mat.onBeforeCompile;
  const nx = Math.sin(corte.giro);
  const nz = Math.cos(corte.giro);
  const plano = { value: new THREE.Vector3(nx, nz, nx * corte.x + nz * corte.z) };
  mat.onBeforeCompile = (shader, renderer) => {
    previo.call(mat, shader, renderer);
    shader.uniforms.uCorte = plano;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCorte;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (dot(vWP.xz, uCorte.xy) < uCorte.z) discard;'
      );
  };
  const llave = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => llave() + '-corte';
  return mat;
}

const _d = new THREE.Object3D();

/** Estructura de techo (armaduras) y luminarias: solo se ve desde dentro del recinto. */
function RoofRig({
  b,
  roofY,
  realista = false,
  metro = 1,
  color,
}: {
  /** Color del techo del recinto real. */
  color?: string;
  b: VenueBounds;
  roofY: number;
  realista?: boolean;
  metro?: number;
}) {
  const group = useRef<THREE.Group>(null);
  const truss = useRef<THREE.InstancedMesh>(null);
  const lamps = useRef<THREE.InstancedMesh>(null);
  const beams = useMemo(() => {
    const out: { x: number; z: number; len: number; rot: number }[] = [];
    const step = Math.max(1.2, (b.rx + b.rz) / 9);
    for (let x = -b.rx; x <= b.rx; x += step) {
      const t = x / b.rx;
      const len = 2 * b.rz * Math.sqrt(Math.max(0, 1 - t * t));
      if (len > 0.5) out.push({ x: b.cx + x, z: b.cz, len, rot: 0 });
    }
    for (let z = -b.rz; z <= b.rz; z += step * 1.6) {
      const t = z / b.rz;
      const len = 2 * b.rx * Math.sqrt(Math.max(0, 1 - t * t));
      if (len > 0.5) out.push({ x: b.cx, z: b.cz + z, len, rot: Math.PI / 2 });
    }
    return out;
  }, [b]);
  const lampSpots = useMemo(() => {
    const out: { x: number; z: number }[] = [];
    const step = Math.max(1.4, (b.rx + b.rz) / 7);
    for (let x = -b.rx; x <= b.rx; x += step)
      for (let z = -b.rz; z <= b.rz; z += step) {
        if ((x * x) / (b.rx * b.rx) + (z * z) / (b.rz * b.rz) < 0.8)
          out.push({ x: b.cx + x, z: b.cz + z });
      }
    return out;
  }, [b]);

  // Plafones: rectángulos cálidos en el techo (lo que se ve al mirar arriba desde una butaca), en rejilla dentro de la elipse.
  const plafones = useMemo(() => {
    if (!realista) return [];
    const out: { x: number; z: number }[] = [];
    const pasoX = 4.6 * metro;
    const pasoZ = 4.0 * metro;
    for (let z = -b.rz * 0.92; z <= b.rz * 0.92; z += pasoZ) {
      const lim = b.rx * 0.88 * Math.sqrt(Math.max(0, 1 - (z / b.rz) * (z / b.rz)));
      for (let x = -lim; x <= lim; x += pasoX) out.push({ x: b.cx + x, z: b.cz + z });
    }
    return out;
  }, [realista, b, metro]);
  // Marcos (negros) y luces (cálidas) de los plafones: una sola malla instanciada, el color va por instancia (una llamada de dibujo, no dos).
  const plafonMalla = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = plafonMalla.current;
    if (!realista || !m) return;
    const n = plafones.length;
    const negro = new THREE.Color('#050506');
    const calido = new THREE.Color(color ? '#f6ead6' : '#c98f55');
    plafones.forEach((p, i) => {
      [
        [i, 0.78, 0.5, 0.015, negro],
        [n + i, 0.5, 0.3, 0.03, calido],
      ].forEach(([k, w, h, y, col]) => {
        _d.position.set(p.x, roofY - (y as number) * metro, p.z);
        _d.rotation.set(0, 0, 0);
        _d.scale.set((w as number) * metro, 0.02 * metro, (h as number) * metro);
        _d.updateMatrix();
        m.setMatrixAt(k as number, _d.matrix);
        m.setColorAt(k as number, col as THREE.Color);
      });
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [plafones, roofY, metro, realista, color]);

  const techoReal = useMemo(
    () =>
      realista
        ? conResplandor(
            new THREE.MeshStandardMaterial({
              color: color ?? '#150f0b',
              emissive: color ?? '#000000',
              emissiveIntensity: color ? 0.14 : 0,
              roughness: 0.92,
              metalness: 0,
            }),
            { resplandor: 1.8 }
          )
        : null,
    [realista, color]
  );
  useLayoutEffect(() => {
    const m = truss.current;
    if (!m) return;
    beams.forEach((beam, i) => {
      _d.position.set(beam.x, roofY - 0.18, beam.z);
      _d.rotation.set(0, beam.rot, 0);
      _d.scale.set(0.12, 0.22, beam.len);
      _d.updateMatrix();
      m.setMatrixAt(i, _d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [beams, roofY]);
  useLayoutEffect(() => {
    const m = lamps.current;
    if (!m) return;
    lampSpots.forEach((p, i) => {
      _d.position.set(p.x, roofY - 0.33, p.z);
      _d.rotation.set(0, 0, 0);
      _d.scale.set(1, 1, 1);
      _d.updateMatrix();
      m.setMatrixAt(i, _d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [lampSpots, roofY]);

  // Desde arriba (vista de maqueta) el techo se quita para ver el recinto completo.
  useFrame(({ camera }) => {
    if (group.current) group.current.visible = !realista && camera.position.y < roofY - 0.2;
    // Los plafones cuelgan del techo: desde arriba (arena vista en perspectiva) flotarían como rayas negras sobre la cancha.
    if (plafonMalla.current) plafonMalla.current.visible = camera.position.y < roofY - 0.2;
  });

  return (
    <>
      {/* Techo: solo se ve desde adentro (su cara mira hacia abajo), así que desde arriba no tapa la sala ni aparece de golpe al bajar. */}
      <mesh
        position={[b.cx, roofY, b.cz]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[b.rx, b.rz, 1]}
        visible={realista}
      >
        <circleGeometry args={[1, 64]} />
        {techoReal ? (
          <primitive object={techoReal} attach="material" />
        ) : (
          <meshStandardMaterial color="#0b0b0d" roughness={0.95} />
        )}
      </mesh>
      {realista && plafones.length > 0 ? (
        <instancedMesh
          ref={plafonMalla}
          args={[undefined, undefined, plafones.length * 2]}
          frustumCulled={false}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </instancedMesh>
      ) : null}
      <group ref={group}>
        {!realista ? (
          <mesh
            position={[b.cx, roofY, b.cz]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[b.rx, b.rz, 1]}
          >
            <circleGeometry args={[1, 64]} />
            <meshStandardMaterial color="#0b0b0d" roughness={0.95} />
          </mesh>
        ) : null}
        <instancedMesh ref={truss} args={[undefined, undefined, Math.max(1, beams.length)]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color="#2a2a2e"
            roughness={0.45}
            metalness={0.8}
            wireframe={false}
          />
        </instancedMesh>
        <instancedMesh ref={lamps} args={[undefined, undefined, Math.max(1, lampSpots.length)]}>
          <cylinderGeometry args={[0.035, 0.045, 0.05, 12]} />
          <meshStandardMaterial color="#111" emissive="#ffe2b0" emissiveIntensity={0.55} />
        </instancedMesh>
      </group>
    </>
  );
}

/** Lo que cuelga del muro solo se ve con la cámara dentro del recinto (asiento, de lado). */
function InsideOnly({ b, top, children }: { b: VenueBounds; top: number; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!g.current) return;
    const dx = (camera.position.x - b.cx) / b.rx;
    const dz = (camera.position.z - b.cz) / b.rz;
    g.current.visible = dx * dx + dz * dz < 0.98 && camera.position.y < top;
  });
  return <group ref={g}>{children}</group>;
}

/**
 * El edificio: piso pulido, muro perimetral con paneles acústicos, cinta LED de la marca,
 * señales de salida y techo con armaduras. Se ajusta al tamaño real del plano.
 */
export function VenueArchitecture({
  seats,
  stage,
  quality,
  look,
  realista = false,
  metro = 1,
  arena = false,
  aireLibre = false,
  aspecto,
  corte = null,
}: {
  /** El muro no se dibuja detrás de este plano (la boca de escena): si no, cruzaba el fondo del escenario. */
  corte?: { x: number; z: number; giro: number } | null;
  /** Colores del recinto real (solo con el dibujo realista). */
  aspecto?: AspectoRecinto;
  realista?: boolean;
  /** Arena: sin las líneas de luz cálida onduladas del muro (son de una sala con escenario al frente). */
  arena?: boolean;
  /** A cielo abierto (solo con el dibujo realista): sin muros ni techo, y el suelo se extiende más allá de las gradas. */
  aireLibre?: boolean;
  /** Unidades del mundo por metro (solo con el dibujo realista: la altura de la sala y las luces de pared van en metros). */
  metro?: number;
  seats: LaidOutSeat[];
  stage?: { x: number; z: number };
  quality: RenderQuality;
  /** Colores del edificio (piso, muro, techo, luz de sala) del tema de la escena. Sin él, los de siempre. */
  look?: { floor: string | null; wall: string | null; roof: boolean; houseLights: boolean };
}) {
  const floorColor = look ? look.floor : '#18171b';
  const wallColor = aireLibre ? null : look ? look.wall : '#9a96a0';
  const showRoof = !aireLibre && (look ? look.roof : true);
  const showHouseLights = look ? look.houseLights && !realista : true;
  const b = useMemo(() => venueBounds(seats, stage), [seats, stage]);
  const wallH = realista ? techoRealista(b, metro) : b.top + Math.max(2, (b.rx + b.rz) * 0.14);
  const roofY = wallH;
  const panel = useMemo(() => {
    const t = acousticPanelTexture();
    if (t) t.repeat.set(Math.round((b.rx + b.rz) * 2.2), Math.max(1, Math.round(wallH / 1.2)));
    return t;
  }, [b, wallH]);
  const ribbon = useMemo(() => {
    const t = ribbonTexture();
    // Repetición negativa: la cinta se ve por dentro del cilindro y sin esto el texto sale al revés.
    if (t) t.repeat.set(-Math.max(2, Math.round((b.rx + b.rz) / 2.2)), 1);
    return t;
  }, [b]);
  const floorFade = useMemo(() => (realista ? floorEdgeTexture() : floorFadeTexture()), [realista]);
  // Realista: piso y muro reciben el resplandor del escenario y reflejan el entorno del recinto.
  const pisoReal = useMemo(
    () =>
      realista && floorColor
        ? conResplandor(
            new THREE.MeshStandardMaterial({
              // Piso negro: la sala está a oscuras y casi toda la luz sale del escenario.
              color: aspecto?.floor
                ? // Más oscuro que en la foto: es lo más claro bajo la luz de la sala y deslumbraba.
                  new THREE.Color(aspecto.floor).multiplyScalar(0.42)
                : new THREE.Color(aireLibre ? '#1d2230' : '#06070a'),
              roughness: 0.46,
              metalness: 0.1,
              transparent: true,
              alphaMap: floorFade ?? undefined,
            }),
            { ruido: 0.08, ruidoEscala: 0.9, resplandor: 0.9 }
          )
        : null,
    [realista, floorColor, floorFade, aireLibre, aspecto?.floor]
  );
  // Sin el dibujo realista el piso real va a media luz, para que las butacas de color sigan siendo lo que resalta.
  const pisoLigero = useMemo(
    () =>
      aspecto?.floor ? new THREE.Color(aspecto.floor).multiplyScalar(0.5) : (floorColor ?? '#000'),
    [aspecto?.floor, floorColor]
  );
  const madera = useMemo(() => {
    if (aspecto?.wall) {
      const p = texturaMuro(aspecto.wall, aspecto.accent);
      const vuelta = (Math.PI * (b.rx + b.rz)) / metro;
      if (p) p.repeat.set(Math.max(4, Math.round(vuelta / TABLERO_M)), wallH / metro / TABLERO_M);
      return p;
    }
    if (!realista) return null;
    const t = maderaListones();
    if (t) t.repeat.set(Math.round((b.rx + b.rz) * 4.5), Math.max(1, Math.round(wallH / 2.4)));
    return t;
  }, [realista, b, wallH, metro, aspecto?.wall, aspecto?.accent]);
  const muroReal = useMemo(
    () =>
      realista && wallColor
        ? cortarDetras(
            conResplandor(
              new THREE.MeshStandardMaterial({
                map: madera ?? panel ?? undefined,
                color: '#ffffff',
                // Un muro claro se ve claro también con la sala a media luz.
                emissive: aspecto?.wall ? '#ffffff' : '#000000',
                emissiveMap: aspecto?.wall ? (madera ?? undefined) : undefined,
                emissiveIntensity: aspecto?.wall ? 0.22 : 0,
                roughness: 0.62,
                metalness: 0.02,
                side: THREE.BackSide,
              }),
              { resplandor: 1.4 }
            ),
            corte
          )
        : null,
    [realista, wallColor, panel, madera, aspecto?.wall, corte]
  );
  // El dibujo ligero, con los muros de verdad: sin resplandor, pero con el mismo corte para no tapar el escenario.
  const muroLigero = useMemo(
    () =>
      !realista && madera
        ? cortarDetras(
            conResplandor(
              new THREE.MeshStandardMaterial({
                map: madera,
                roughness: 0.9,
                metalness: 0.05,
                side: THREE.BackSide,
              }),
              { resplandor: 0 }
            ),
            corte
          )
        : null,
    [realista, madera, corte]
  );
  // Dos líneas de luz cálida que ondulan en el muro (la sala está a oscuras; lo único que no es del escenario).
  const lineasMuro = useMemo(() => {
    // Solo en una sala grande, con la pared de fondo lejos: en un teatro o un recinto chico el tubo cruza junto a la pantalla y parece una
    // barra suelta.
    if (!realista || arena || aireLibre || seats.length < 3000) return [];
    const perim = Math.PI * (3 * (b.rx + b.rz) - Math.sqrt((3 * b.rx + b.rz) * (b.rx + 3 * b.rz)));
    const ciclos = Math.max(6, Math.round(perim / (14 * metro)));
    // A 5 y 8.5 m del piso (no sobre la última fila): son las que se ven en los muros junto al escenario, a la altura del ojo.
    const tubos = [5, 8.5, 0].map((alturaM, k) => {
      const pts: THREE.Vector3[] = [];
      const N = 360;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const y =
          k === 2
            ? wallH - 0.32 * metro
            : Math.min(
                wallH - 0.5 * metro,
                alturaM * metro + Math.sin(a * ciclos + k * 1.7) * 0.3 * metro
              );
        pts.push(
          new THREE.Vector3(b.cx + Math.cos(a) * b.rx * 0.996, y, b.cz + Math.sin(a) * b.rz * 0.996)
        );
      }
      return new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts, true),
        N,
        0.07 * metro,
        5,
        true
      );
    });
    // Las dos ondulantes llevan el mismo color: una sola geometría (una llamada de dibujo); la del borde de arriba va aparte.
    const claras = mergeGeometries([tubos[0]!, tubos[1]!])!;
    tubos[0]!.dispose();
    tubos[1]!.dispose();
    return [claras, tubos[2]!];
  }, [realista, arena, aireLibre, seats.length, b, wallH, metro]);
  const ribbonY = b.top + 0.55;
  const ribbonH = Math.max(0.16, (b.rx + b.rz) * 0.012);
  const exitSigns = useMemo(() => {
    const out: { x: number; z: number; rot: number }[] = [];
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / n;
      const x = b.cx + Math.cos(a) * b.rx * 0.985;
      const z = b.cz + Math.sin(a) * b.rz * 0.985;
      out.push({ x, z, rot: Math.atan2(b.cx - x, b.cz - z) });
    }
    return out;
  }, [b]);

  const houseLights = useMemo(() => {
    const n = quality === 'high' ? 8 : 5;
    const span = Math.max(b.rx, b.rz);
    const out: { x: number; y: number; z: number; intensity: number; distance: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      out.push({
        x: b.cx + Math.cos(a) * b.rx * 0.62,
        y: wallH * 0.86,
        z: b.cz + Math.sin(a) * b.rz * 0.62,
        intensity: 0.9 * span * span * 0.012 + 0.6,
        distance: span * 1.25,
      });
    }
    return out;
  }, [b, wallH, quality]);

  return (
    <group>
      {/* Piso: concreto pulido con reflejo suave de las luces del escenario. */}
      {floorColor ? (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[b.cx, -0.02, b.cz]}
          scale={
            realista
              ? [b.rx * (aireLibre ? 1.7 : 1.02), b.rz * (aireLibre ? 1.7 : 1.02), 1]
              : undefined
          }
          receiveShadow
        >
          {pisoReal ? (
            <circleGeometry args={[1, 64]} />
          ) : (
            <planeGeometry args={[b.rx * 4, b.rz * 4]} />
          )}
          {pisoReal ? (
            <primitive object={pisoReal} attach="material" />
          ) : quality === 'high' ? (
            <MeshReflectorMaterial
              resolution={512}
              blur={[320, 90]}
              mixBlur={1.4}
              mixStrength={1.1}
              mirror={0.35}
              roughness={0.62}
              depthScale={0.6}
              minDepthThreshold={0.4}
              maxDepthThreshold={1.2}
              color={floorColor}
              metalness={0.25}
            />
          ) : (
            <meshStandardMaterial
              color={pisoLigero}
              roughness={0.5}
              metalness={0.2}
              transparent
              alphaMap={floorFade ?? undefined}
            />
          )}
        </mesh>
      ) : null}

      {/* Muro perimetral: solo se pinta la cara de dentro, así desde fuera se ve como maqueta abierta. */}
      {wallColor ? (
        <mesh position={[b.cx, wallH / 2 - 0.02, b.cz]} scale={[b.rx, 1, b.rz]}>
          <cylinderGeometry args={[1, 1, wallH, 96, 1, true]} />
          {(muroReal ?? muroLigero) ? (
            <primitive object={(muroReal ?? muroLigero)!} attach="material" />
          ) : (
            <meshStandardMaterial
              map={panel ?? undefined}
              color={wallColor}
              roughness={0.9}
              metalness={0.05}
              side={THREE.BackSide}
            />
          )}
        </mesh>
      ) : null}

      {lineasMuro.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={i === 1 ? '#c98a48' : '#ffd9a0'} toneMapped={false} />
        </mesh>
      ))}

      {/* Cinta LED de la marca sobre la última fila (en el dibujo realista no va: el muro de madera queda limpio). */}
      {wallColor && !realista && !aspecto?.wall ? (
        <mesh position={[b.cx, ribbonY, b.cz]} scale={[b.rx * 0.992, 1, b.rz * 0.992]}>
          <cylinderGeometry args={[1, 1, ribbonH, 128, 1, true]} />
          <meshStandardMaterial
            map={ribbon ?? undefined}
            emissiveMap={ribbon ?? undefined}
            emissive="#ffffff"
            emissiveIntensity={1.15}
            color="#000"
            side={THREE.BackSide}
            toneMapped={false}
          />
        </mesh>
      ) : null}

      {/* Luz de sala: focos cálidos colgados sobre las gradas, como en un recinto antes del show.
          Hacen charcos de luz en las butacas en vez del gris parejo de una luz general. */}
      {quality !== 'low' && showHouseLights
        ? houseLights.map((l, i) => (
            <pointLight
              key={i}
              position={[l.x, l.y, l.z]}
              intensity={l.intensity}
              distance={l.distance}
              decay={1.6}
              color="#ffd9a8"
            />
          ))
        : null}

      <InsideOnly b={b} top={wallH}>
        {(realista ? [] : exitSigns).map((s, i) => (
          <group
            key={i}
            position={[s.x, Math.min(wallH - 0.3, b.top + 0.18), s.z]}
            rotation={[0, s.rot, 0]}
          >
            <mesh>
              <boxGeometry args={[0.5, 0.17, 0.04]} />
              <meshStandardMaterial
                color="#06240f"
                emissive="#18c35a"
                emissiveIntensity={1.4}
                toneMapped={false}
              />
            </mesh>
            <Rotulo
              position={[0, 0, 0.025]}
              fontSize={0.1}
              color="#eafff0"
              anchorX="center"
              anchorY="middle"
            >
              SALIDA
            </Rotulo>
          </group>
        ))}
      </InsideOnly>

      {showRoof ? (
        <RoofRig b={b} roofY={roofY} realista={realista} metro={metro} color={aspecto?.ceiling} />
      ) : null}
    </group>
  );
}
