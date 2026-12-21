'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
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

function courtTexture(): THREE.CanvasTexture | null {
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
  g.rotate(-Math.PI / 2);
  g.fillStyle = '#e8cf98';
  g.font = `700 ${0.9 * m}px "Inter", "Segoe UI", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('BLACK TICKET', 0, 0);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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

export function SportsCourt({
  pose,
  quality,
  animate,
  unit = 1,
  hide,
  realista = false,
  pantalla,
}: {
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
  const court = useMemo(() => courtTexture(), []);
  const board = useMemo(() => scoreboardTexture(), []);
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
  const boardY = Math.max(5 * u, d * 0.5);
  const bw = Math.max(0.8, w * 0.2);
  const bh = bw * 0.55;
  const hoopY = 3.05 * (w / 15);
  return (
    <group ref={root} position={[pose.x, 0, pose.z]} rotation={[0, pose.rotation, 0]}>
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
          roughness={0.32}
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
          <meshStandardMaterial color="#0b0c10" metalness={0.6} roughness={0.4} />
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
          intensity={2.2}
          distance={d * 1.4}
          decay={2}
          position={[0, -bh, 0]}
        />
      </group>
      {/* Luz de transmisión: la cancha brilla más que las gradas, como en la tele. */}
      <spotLight
        position={[0, boardY * 1.6, 0]}
        angle={0.9}
        penumbra={0.6}
        intensity={8}
        distance={boardY * 4}
        color="#fff3e2"
        castShadow={quality !== 'low'}
      />
    </group>
  );
}
