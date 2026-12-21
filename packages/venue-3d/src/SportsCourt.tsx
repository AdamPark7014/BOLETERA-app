'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { conResplandor } from './materiales';
import { butacaMedia } from './butaca';
import type { PantallaEscenario } from './EscenarioSala';
import type { StagePose } from './ConcertStage';
import type { RenderQuality } from './quality';
import { nearHoopSide, type Venue3DHide } from './sceneControl';

const _local = new THREE.Vector3();

/**
 * Cancha de básquetbol para los eventos deportivos (escenario `kind: 'field'`): duela de maple
 * con sus líneas, aros en los dos extremos y el marcador central colgado del techo con cuatro
 * pantallas, como en una arena profesional. Reemplaza al escenario de concierto.
 */

function courtTexture(realista = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 1024;
  const H = 1920; // la cancha es 15 × 28 m: el canvas sigue esa proporción (eje largo = z)
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // Duela: tablones con vetas suaves.
  g.fillStyle = '#c99a5b';
  g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) {
    const shade = 0.06 * Math.sin(x * 12.9898) * Math.sin(x * 78.233);
    g.fillStyle = shade > 0 ? `rgba(255,236,200,${shade})` : `rgba(80,45,15,${-shade})`;
    g.fillRect(x, 0, 16, H);
    g.fillStyle = 'rgba(60,35,10,0.18)';
    g.fillRect(x, 0, 1, H);
  }
  // Pintura de las zonas restringidas y círculo central con el color de la marca.
  const m = W / 15; // px por metro
  g.fillStyle = '#5a1f26';
  const keyW = 4.9 * m;
  const keyL = 5.8 * m;
  g.fillRect((W - keyW) / 2, 0, keyW, keyL);
  g.fillRect((W - keyW) / 2, H - keyL, keyW, keyL);
  g.strokeStyle = '#f5efe3';
  g.lineWidth = 0.05 * m;
  g.strokeRect(g.lineWidth, g.lineWidth, W - 2 * g.lineWidth, H - 2 * g.lineWidth);
  g.beginPath();
  g.moveTo(0, H / 2);
  g.lineTo(W, H / 2);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, H / 2, 1.8 * m, 0, Math.PI * 2);
  g.fillStyle = '#5a1f26';
  g.fill();
  g.stroke();
  g.strokeRect((W - keyW) / 2, 0, keyW, keyL);
  g.strokeRect((W - keyW) / 2, H - keyL, keyW, keyL);
  for (const [y, dir] of [
    [keyL, 1],
    [H - keyL, -1],
  ] as const) {
    g.beginPath();
    g.arc(W / 2, y, 1.8 * m, dir > 0 ? 0 : Math.PI, dir > 0 ? Math.PI : Math.PI * 2);
    g.stroke();
  }
  // Línea de tres: rectas en las esquinas y arco de 6.75 m.
  for (const [y0, dir] of [
    [1.575 * m, 1],
    [H - 1.575 * m, -1],
  ] as const) {
    g.beginPath();
    g.moveTo(0.9 * m, dir > 0 ? 0 : H);
    g.lineTo(0.9 * m, y0 + dir * 1.4 * m);
    const r = 6.75 * m;
    const a = Math.acos((W / 2 - 0.9 * m) / r);
    if (dir > 0) g.arc(W / 2, y0, r, Math.PI - a, a, true);
    else g.arc(W / 2, y0, r, Math.PI + a, -a);
    g.lineTo(W - 0.9 * m, dir > 0 ? 0 : H);
    g.stroke();
  }
  g.save();
  g.translate(W / 2, H / 2);
  g.fillStyle = '#e8cf98';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (realista) {
    // Derecho para quien mira desde el lado de la cámara (arriba del lienzo = el fondo de la cancha) y dentro del círculo: dos renglones.
    let tam = 0.62 * m;
    g.font = `700 ${tam}px "Inter", "Segoe UI", sans-serif`;
    const ancho = g.measureText('TICKET').width;
    if (ancho > 2.6 * m) tam *= (2.6 * m) / ancho;
    g.font = `700 ${tam}px "Inter", "Segoe UI", sans-serif`;
    g.fillText('BLACK', 0, -tam * 0.58);
    g.fillText('TICKET', 0, tam * 0.58);
  } else {
    g.rotate(-Math.PI / 2);
    g.font = `700 ${0.9 * m}px "Inter", "Segoe UI", sans-serif`;
    g.fillText('BLACK TICKET', 0, 0);
  }
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Mancha de luz suave (centro blanco, orilla transparente) para la luz de cancha que cae sobre el piso del recinto. */
function luzDeCanchaTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.3, 'rgba(255,255,255,0.62)');
  r.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function scoreboardTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { c, tex };
}

function drawScore(c: HTMLCanvasElement, t: number) {
  const g = c.getContext('2d')!;
  g.fillStyle = '#05060a';
  g.fillRect(0, 0, c.width, c.height);
  const glow = g.createRadialGradient(256, 128, 10, 256, 128, 300);
  glow.addColorStop(0, 'rgba(232,207,152,0.25)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e8cf98';
  g.font = '700 34px "Inter", "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.fillText('LOCAL', 120, 60);
  g.fillText('VISITA', 392, 60);
  g.fillStyle = '#fff6e6';
  g.font = '800 110px "Inter", "Segoe UI", sans-serif';
  const pts = Math.floor(t / 7);
  g.fillText(String(62 + (pts % 9)), 120, 170);
  g.fillText(String(58 + ((pts * 2) % 7)), 392, 170);
  g.fillStyle = '#ff5a4f';
  g.font = '700 40px "Inter", "Segoe UI", sans-serif';
  const left = 600 - Math.floor(t % 600);
  g.fillText(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, 256, 230);
}

/**
 * Marcador del dibujo realista: sin cifras inventadas. Apagado (vidrio oscuro con un borde de luz apenas visible) o, si el evento trae arte,
 * con el arte y el título del evento, recortado a la cara del marcador alrededor de su `foco`.
 */
function dibujarMarcadorApagado(
  c: HTMLCanvasElement,
  p: PantallaEscenario | undefined,
  img: HTMLImageElement | null
) {
  const g = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  g.fillStyle = '#05060a';
  g.fillRect(0, 0, W, H);
  if (img && img.naturalWidth > 0) {
    const escala = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const sw = W / escala;
    const sh = H / escala;
    const fx = Math.min(1, Math.max(0, p?.foco?.[0] ?? 0.5));
    const fy = Math.min(1, Math.max(0, p?.foco?.[1] ?? 0.5));
    const sx = Math.min(img.naturalWidth - sw, Math.max(0, fx * img.naturalWidth - sw / 2));
    const sy = Math.min(img.naturalHeight - sh, Math.max(0, fy * img.naturalHeight - sh / 2));
    g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, 0, W, H);
  } else if (p?.titulo?.trim()) {
    g.fillStyle = '#d9d2c2';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let tam = H * 0.2;
    const texto = p.titulo.trim().toUpperCase();
    g.font = `700 ${tam}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;
    const ancho = g.measureText(texto).width;
    if (ancho > W * 0.86) tam = (tam * W * 0.86) / ancho;
    g.font = `700 ${tam}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;
    g.fillText(texto, W / 2, H / 2);
  } else {
    // Apagado: un reflejo tenue, como el vidrio de una pantalla sin señal.
    const brillo = g.createLinearGradient(0, 0, W, H);
    brillo.addColorStop(0, 'rgba(120,130,160,0.10)');
    brillo.addColorStop(0.5, 'rgba(120,130,160,0.02)');
    brillo.addColorStop(1, 'rgba(120,130,160,0.06)');
    g.fillStyle = brillo;
    g.fillRect(0, 0, W, H);
  }
}

/**
 * Butacas de cancha (dibujo realista): dos filas de butacas alrededor de la duela, de frente a ella, con el MISMO modelo (cojín, respaldo
 * y base de bordes suaves) y la misma tela que las del resto del recinto. Una sola llamada de dibujo.
 */
function ButacasCancha({ w, d }: { w: number; d: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  // Una cancha mide ~28 m de largo: de ahí sale la escala (unidades del mundo por metro) sin depender del resto del recinto.
  const cm = d / 28;
  const puestos = useMemo(() => {
    const out: { x: number; z: number; yaw: number; fila: number }[] = [];
    const hx = (w * 1.18) / 2;
    const hz = (d * 1.1) / 2;
    const paso = 0.56 * cm;
    [1.0, 1.9].forEach((f, fila) => {
      const X = hx + f * cm;
      const Z = hz + f * cm;
      // La butaca mira a −z local: a la derecha (x > 0) gira +90° para mirar a −x, y así hacia el centro.
      for (let z = -hz; z <= hz + 1e-6; z += paso)
        for (const sx of [-1, 1]) out.push({ x: sx * X, z, yaw: sx * (Math.PI / 2), fila });
      for (let x = -hx + paso / 2; x <= hx; x += paso)
        for (const sz of [-1, 1]) out.push({ x, z: sz * Z, yaw: sz > 0 ? 0 : Math.PI, fila });
    });
    return out;
  }, [w, d, cm]);
  const geo = useMemo(() => butacaMedia(), []);
  const mat = useMemo(
    () =>
      conResplandor(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.82,
          metalness: 0,
          emissive: '#0c0f1a',
        }),
        { resplandor: 1.3 }
      ),
    []
  );
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const c = new THREE.Color();
    puestos.forEach((p, i) => {
      _sillaO.position.set(p.x, 0.01, p.z);
      _sillaO.rotation.set(0, p.yaw, 0);
      _sillaO.scale.set(cm, cm, cm);
      _sillaO.updateMatrix();
      m.setMatrixAt(i, _sillaO.matrix);
      m.setColorAt(i, c.set(p.fila === 0 ? '#3550a0' : '#8a2142'));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [puestos, cm]);
  // La geometría de la butaca es compartida con las gradas (se guarda en caché): no se libera aquí.
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <instancedMesh
      ref={ref}
      key={puestos.length}
      args={[geo, mat, puestos.length]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}
const _sillaO = new THREE.Object3D();

export function SportsCourt({
  pose,
  quality,
  animate,
  unit = 1,
  hide,
  realista = false,
  pantalla,
  piso,
}: {
  /** Con `realista`: el piso del recinto bajo toda la gradería (centro y radios en el mundo), para que entre la duela y las gradas no quede el vacío negro. */
  piso?: { x: number; z: number; rx: number; rz: number };
  /** Con `realista`: el arte del evento para el marcador (sin él, apagado; nunca cifras de mentira). */
  pantalla?: PantallaEscenario;
  /** Dibujo realista: la tapa del marcador no se sobreexpone con el reflector de arriba (se leía como un disco crema enorme). */
  realista?: boolean;
  pose: StagePose;
  quality: RenderQuality;
  animate: boolean;
  unit?: number;
  /** Quita lo que cruza la vista (poste y marcador del centro, aro cercano). Sin él se dibuja todo, como siempre. */
  hide?: Venue3DHide;
}) {
  const root = useRef<THREE.Group>(null);
  const hoops = useRef<(THREE.Group | null)[]>([null, null]);
  const nearSide = useRef<-1 | 0 | 1>(0);
  const hideNear = Boolean(hide?.nearHoop);
  // El aro «cercano» es el del lado donde está la cámara (en el sistema de la cancha): se actualiza con la cámara, sin re-render.
  useFrame(({ camera }) => {
    const [a, b] = hoops.current;
    if (!hideNear || !root.current) {
      if (a && !a.visible) a.visible = true;
      if (b && !b.visible) b.visible = true;
      nearSide.current = 0;
      return;
    }
    _local.copy(camera.position);
    root.current.worldToLocal(_local);
    const side = nearHoopSide(_local.z, nearSide.current);
    nearSide.current = side;
    if (a) a.visible = side !== -1;
    if (b) b.visible = side !== 1;
  });
  const court = useMemo(() => courtTexture(realista), [realista]);
  const board = useMemo(() => scoreboardTexture(), []);
  const luzCancha = useMemo(() => (realista ? luzDeCanchaTexture() : null), [realista]);
  const last = useRef(-1);
  const claveArte = `${pantalla?.url ?? ''}|${pantalla?.foco?.join(',') ?? ''}|${pantalla?.titulo ?? ''}`;
  useEffect(() => {
    if (!board) return;
    if (!realista) {
      drawScore(board.c, 0);
      board.tex.needsUpdate = true;
      return;
    }
    let vivo = true;
    dibujarMarcadorApagado(board.c, pantalla, null);
    board.tex.needsUpdate = true;
    if (pantalla?.url) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!vivo) return;
        dibujarMarcadorApagado(board.c, pantalla, img);
        board.tex.needsUpdate = true;
      };
      img.onerror = () => undefined;
      img.src = pantalla.url;
    }
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, realista, claveArte]);
  useFrame(({ clock }) => {
    if (!animate || !board || realista) return;
    const s = Math.floor(clock.elapsedTime);
    if (s === last.current) return;
    last.current = s;
    drawScore(board.c, s);
    board.tex.needsUpdate = true;
  });

  const w = pose.width;
  const d = pose.depth;
  const u = Math.min(1, Math.max(0.12, unit));
  // Marcador central: a la altura de las gradas altas, nunca tapando la cancha desde abajo.
  // Dibujo realista: marcador más chico (desde la vista general de arriba, con la cámara cerca, tapaba media cancha por la perspectiva).
  const luzY = Math.max(5 * u, d * 0.5);
  // Visto desde arriba, un marcador colgado sobre el centro cae encima de la zona de tiro (el paralaje lo corre hacia el fondo): en el dibujo
  // realista cuelga mucho más alto, de modo que se proyecta sobre la gradería de atrás y no sobre la duela.
  const boardY = realista ? Math.max(5 * u, d * 0.95) : luzY;
  // (El mínimo de 0.8 era de un mundo a escala 1: con el recinto a escala chica el marcador salía del tamaño de media cancha.)
  const bw = realista ? Math.max(0.1, w * 0.12) : Math.max(0.8, w * 0.2);
  const bh = bw * 0.55;
  const hoopY = 3.05 * (w / 15);
  const pisoMat = useMemo(
    () =>
      realista
        ? conResplandor(
            new THREE.MeshStandardMaterial({
              color: '#121116',
              roughness: 0.78,
              metalness: 0.04,
              emissive: '#040306',
            }),
            { resplandor: 1.0 }
          )
        : null,
    [realista]
  );
  return (
    <>
      {realista && piso && pisoMat ? (
        <mesh
          position={[piso.x, 0.003, piso.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[piso.rx, piso.rz, 1]}
          material={pisoMat}
        >
          <circleGeometry args={[1, 96]} />
        </mesh>
      ) : null}
      <group ref={root} position={[pose.x, 0, pose.z]} rotation={[0, pose.rotation, 0]}>
        {/* Piso de duela de recinto alrededor y sus butacas de cancha. */}
        {realista ? (
          <>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
              <planeGeometry args={[w * 1.18 + 7.4 * (d / 28), d * 1.1 + 7.4 * (d / 28)]} />
              <meshStandardMaterial color="#2a2019" roughness={0.6} emissive="#120d0a" />
            </mesh>
            <ButacasCancha w={w} d={d} />
            {luzCancha ? (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0075, 0]} renderOrder={1}>
                <planeGeometry args={[w * 3.4, d * 2.1]} />
                <meshBasicMaterial
                  map={luzCancha}
                  color="#ffd2a0"
                  opacity={0.55}
                  transparent
                  blending={THREE.AdditiveBlending}
                  depthWrite={false}
                  toneMapped={false}
                />
              </mesh>
            ) : null}
          </>
        ) : null}
        {/* Duela con su borde de piso oscuro alrededor. */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} receiveShadow>
          <planeGeometry args={[w * 1.18, d * 1.1]} />
          <meshStandardMaterial color="#26262c" roughness={0.6} metalness={0.1} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} receiveShadow>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial
            map={court ?? undefined}
            emissive="#ffffff"
            emissiveMap={court ?? undefined}
            emissiveIntensity={0.16}
            roughness={realista ? 0.62 : 0.32}
            metalness={0.05}
          />
        </mesh>
        {/* Aros con tablero de vidrio en los dos extremos. */}
        {[-1, 1].map((side) => (
          <group
            key={side}
            ref={(g) => {
              hoops.current[side < 0 ? 0 : 1] = g;
            }}
            position={[0, 0, side * (d / 2 - d * 0.045)]}
          >
            <mesh position={[0, hoopY * 0.5, side * d * 0.03]} castShadow>
              <boxGeometry args={[w * 0.012, hoopY, w * 0.012]} />
              <meshStandardMaterial color="#1d1f24" metalness={0.7} roughness={0.35} />
            </mesh>
            <mesh position={[0, hoopY * 1.08, 0]}>
              <boxGeometry args={[w * 0.12, w * 0.07, w * 0.004]} />
              <meshPhysicalMaterial
                color="#dfe8ef"
                transmission={quality === 'high' ? 0.8 : 0}
                transparent
                opacity={0.45}
                roughness={0.05}
              />
            </mesh>
            <mesh position={[0, hoopY, -side * w * 0.03]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[w * 0.016, w * 0.0018, 6, 18]} />
              <meshStandardMaterial color="#ff6a2b" emissive="#5a1a05" metalness={0.4} />
            </mesh>
          </group>
        ))}
        {/* Marcador central de cuatro caras con su estructura. */}
        <group position={[0, boardY, 0]}>
          {[0, 1, 2, 3].map((i) => (
            <mesh
              key={i}
              visible={!hide?.scoreboard}
              rotation={[0, (i * Math.PI) / 2, 0]}
              position={[
                Math.sin((i * Math.PI) / 2) * bw * 0.5,
                0,
                Math.cos((i * Math.PI) / 2) * bw * 0.5,
              ]}
            >
              <planeGeometry args={[bw, bh]} />
              <meshStandardMaterial
                map={board?.tex ?? undefined}
                emissive="#ffffff"
                emissiveMap={board?.tex ?? undefined}
                emissiveIntensity={realista ? 0.55 : 1.1}
                toneMapped={false}
              />
            </mesh>
          ))}
          <mesh visible={!hide?.scoreboard}>
            <boxGeometry args={[bw * 0.98, bh * 1.04, bw * 0.98]} />
            {/* Dibujo realista: caja negra sin luz (ni el reflector de arriba ni el entorno le sacan un resplandor blanco encima). */}
            {realista ? (
              <meshBasicMaterial color="#06070a" />
            ) : (
              <meshStandardMaterial color="#0b0c10" metalness={0.6} roughness={0.4} />
            )}
          </mesh>
          <mesh position={[0, bh * 0.7, 0]} visible={!hide?.scoreboard && !realista}>
            <cylinderGeometry args={[bw * 0.55, bw * 0.55, bh * 0.25, 24]} />
            <meshStandardMaterial
              color={realista ? '#020203' : '#111216'}
              emissive="#e8cf98"
              emissiveIntensity={realista ? 0 : 0.35}
              metalness={realista ? 0 : 0.6}
              roughness={realista ? 1 : 0.4}
            />
          </mesh>
          <mesh position={[0, bh * 3, 0]} visible={!hide?.mast && !hide?.scoreboard}>
            <cylinderGeometry args={[bw * 0.015, bw * 0.015, bh * 4.2, 6]} />
            <meshStandardMaterial color="#202228" metalness={0.8} roughness={0.3} />
          </mesh>
          <pointLight
            color="#ffe6c4"
            intensity={realista ? 1.1 : 2.2}
            distance={d * 1.4}
            decay={2}
            position={[0, -bh - (boardY - luzY), 0]}
          />
        </group>
        {/* Luz de transmisión: la cancha brilla más que las gradas, como en la tele. */}
        <spotLight
          position={[0, luzY * 1.6, 0]}
          angle={0.9}
          penumbra={0.6}
          intensity={realista ? 5 : 8}
          distance={luzY * 4}
          color="#fff3e2"
          castShadow={quality !== 'low'}
        />
      </group>
    </>
  );
}
