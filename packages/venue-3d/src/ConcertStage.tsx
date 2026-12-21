'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { BT } from './btTokens';
import type { RenderQuality } from './quality';

export type StagePose = {
  x: number;
  y: number;
  height?: number;
  z: number;
  width: number;
  depth: number;
  rotation: number;
};

/** Pantalla LED: se dibuja en el navegador y se anima a 15 cuadros por segundo. */
function useLedTexture(animate: boolean, sobrio = false) {
  const state = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { canvas, ctx: canvas.getContext('2d')!, tex };
  }, []);

  const draw = (t: number) => {
    if (!state) return;
    const { ctx: g, tex } = state;
    const W = 512;
    const H = 256;
    if (sobrio) {
      // Pantalla de espera ENCENDIDA (la del arte del evento mientras no llega): resplandor cálido al centro, rayos lentos y
      // rejilla de LEDs fina. Sin orbe ni barras: eso era de maqueta.
      const bgS = g.createRadialGradient(W * 0.5, H * 0.6, 0, W * 0.5, H * 0.6, W * 0.66);
      bgS.addColorStop(0, '#ffd79a');
      bgS.addColorStop(0.3, '#f4719f');
      bgS.addColorStop(0.7, '#8a2f96');
      bgS.addColorStop(1, '#2a1252');
      g.fillStyle = bgS;
      g.fillRect(0, 0, W, H);
      g.save();
      g.translate(W * 0.5, H * 0.62);
      g.globalCompositeOperation = 'lighter';
      const rayos = 22;
      for (let i = 0; i < rayos; i++) {
        const a = ((i + t * 0.05) / rayos) * Math.PI * 2;
        g.fillStyle = `rgba(255,236,214,${0.1 + 0.05 * Math.sin(t * 0.9 + i * 1.7)})`;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a - 0.05) * W, Math.sin(a - 0.05) * W);
        g.lineTo(Math.cos(a + 0.05) * W, Math.sin(a + 0.05) * W);
        g.closePath();
        g.fill();
      }
      g.restore();
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(0,0,0,0.2)';
      for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
      for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1, H);
      tex.needsUpdate = true;
      return;
    }
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#07060a');
    bg.addColorStop(1, '#140c06');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // Resplandor central que respira.
    const pulse = 0.75 + 0.25 * Math.sin(t * 1.6);
    const glow = g.createRadialGradient(W / 2, H * 0.55, 4, W / 2, H * 0.55, W * 0.55);
    glow.addColorStop(0, `rgba(255,226,160,${0.95 * pulse})`);
    glow.addColorStop(0.25, `rgba(214,160,72,${0.55 * pulse})`);
    glow.addColorStop(0.6, 'rgba(120,40,90,0.25)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    // Rayos que giran desde el centro.
    g.save();
    g.translate(W / 2, H * 0.55);
    g.rotate(t * 0.15);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      g.rotate((Math.PI * 2) / 14);
      const a = 0.08 + 0.06 * Math.sin(t * 2 + i);
      g.fillStyle = `rgba(230,190,120,${a})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(W, -14);
      g.lineTo(W, 14);
      g.closePath();
      g.fill();
    }
    g.restore();
    // Barras de ecualizador abajo.
    g.globalCompositeOperation = 'lighter';
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const v = 0.25 + 0.75 * Math.abs(Math.sin(t * 3.1 + i * 0.55) * Math.cos(t * 1.3 + i * 0.21));
      const h = v * H * 0.28;
      const x = (i / bars) * W;
      g.fillStyle = `rgba(${200 + 40 * v},${150 + 50 * v},90,0.55)`;
      g.fillRect(x + 2, H - h, W / bars - 4, h);
    }
    g.globalCompositeOperation = 'source-over';
    // Rejilla de LEDs: de cerca se lee como pantalla real.
    g.fillStyle = 'rgba(0,0,0,0.42)';
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
    for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1, H);
    tex.needsUpdate = true;
  };

  useEffect(() => {
    draw(1.2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const last = useRef(0);
  useFrame(({ clock }) => {
    if (!animate) return;
    const t = clock.getElapsedTime();
    if (t - last.current < 1 / 15) return;
    last.current = t;
    draw(t);
  });

  return state?.tex ?? null;
}

let _trussTex: THREE.CanvasTexture | null = null;
/** Celosía de aluminio en una textura con huecos: parece truss real sin miles de tubos. */
function trussTexture() {
  if (typeof document === 'undefined') return null;
  if (_trussTex) return _trussTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 58, 58);
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(3, 3);
  g.lineTo(61, 61);
  g.moveTo(61, 3);
  g.lineTo(3, 61);
  g.stroke();
  _trussTex = new THREE.CanvasTexture(c);
  _trussTex.wrapS = THREE.RepeatWrapping;
  _trussTex.wrapT = THREE.RepeatWrapping;
  return _trussTex;
}

const beamVertex = /* glsl */ `
  varying float vY;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    vY = position.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const beamFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLen;
  uniform float uOpacity;
  varying float vY;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    float along = clamp(1.0 + vY / uLen, 0.0, 1.0);
    float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
    float a = uOpacity * pow(along, 1.8) * edge;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

const _o = new THREE.Object3D();

/** Cabezas robóticas con haz visible (como en el humo de un concierto). */
function MovingHeads({
  count,
  span,
  y,
  z,
  reach,
  animate,
  scale,
  intenso = false,
}: {
  /** Haces anchos y bien visibles en el aire (dibujo realista). */
  intenso?: boolean;
  count: number;
  span: number;
  y: number;
  z: number;
  reach: number;
  animate: boolean;
  scale: number;
}) {
  const heads = useRef<THREE.Group[]>([]);
  const colors = useMemo(
    () =>
      Array.from({ length: count }, (_, i) =>
        i % 3 === 1 ? '#ffd9a0' : i % 3 === 2 ? '#b98cff' : '#fff1d6'
      ),
    [count]
  );
  const materials = useMemo(
    () =>
      colors.map(
        (c) =>
          new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color(c) },
              uLen: { value: reach },
              uOpacity: { value: intenso ? 0.3 : 0.2 },
            },
            vertexShader: beamVertex,
            fragmentShader: beamFragment,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          })
      ),
    [colors, reach, intenso]
  );
  const coneGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(reach * (intenso ? 0.05 : 0.09), reach, 28, 1, true);
    // Vértice del cono en el origen y el haz hacia abajo.
    g.rotateX(Math.PI);
    g.translate(0, -reach / 2, 0);
    return g;
  }, [reach, intenso]);

  useFrame(({ clock }) => {
    const t = animate ? clock.getElapsedTime() : 2.4;
    heads.current.forEach((h, i) => {
      if (!h) return;
      const phase = i * 0.7;
      // Barren el público: inclinados hacia el frente y abriéndose en abanico.
      h.rotation.x = -(0.55 + 0.28 * Math.sin(t * 0.6 + phase));
      h.rotation.z =
        (i / Math.max(1, count - 1) - 0.5) * 1.0 + 0.32 * Math.sin(t * 0.45 + phase * 1.3);
    });
  });

  return (
    <group position={[0, y, z]}>
      {Array.from({ length: count }, (_, i) => {
        const x = (i / Math.max(1, count - 1) - 0.5) * span;
        return (
          <group key={i} position={[x, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.16 * scale, 0.14 * scale, 0.16 * scale]} />
              <meshStandardMaterial color="#1b1b1e" metalness={0.6} roughness={0.4} />
            </mesh>
            <group
              ref={(el) => {
                if (el) heads.current[i] = el;
              }}
            >
              <mesh position={[0, -0.09 * scale, 0]}>
                <sphereGeometry args={[0.06 * scale, 16, 12]} />
                <meshStandardMaterial
                  color="#222"
                  emissive={colors[i]}
                  emissiveIntensity={3}
                  toneMapped={false}
                />
              </mesh>
              <mesh geometry={coneGeo} material={materials[i]} frustumCulled={false} />
            </group>
          </group>
        );
      })}
    </group>
  );
}

/** Arreglo lineal de bocinas colgado, con su curva en J. */
function LineArray({ x, top, size }: { x: number; top: number; size: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const n = 10;
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    let y = top;
    let tilt = 0;
    for (let i = 0; i < n; i++) {
      _o.position.set(x, y, 0);
      _o.rotation.set(tilt, 0, 0);
      _o.scale.set(1, 1, 1);
      _o.updateMatrix();
      m.setMatrixAt(i, _o.matrix);
      y -= size * 0.3;
      tilt += i < 5 ? 0.02 : 0.07;
    }
    m.instanceMatrix.needsUpdate = true;
  }, [x, top, size]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, n]} castShadow>
      <boxGeometry args={[size * 1.1, size * 0.28, size * 0.55]} />
      <meshStandardMaterial color="#121214" roughness={0.75} metalness={0.25} />
    </instancedMesh>
  );
}

/**
 * Escenario de concierto: tarima con canto LED, pantalla principal y laterales animadas,
 * truss de aluminio, bocinas colgadas y cabezas robóticas con haz.
 */
export function ConcertStage({
  pose,
  z = -6.6,
  unit = 1,
  showLabel = true,
  quality,
  animate,
  sobrio = false,
}: {
  /** Pantalla y luces sobrias (sin orbe ni barras); la luz sobre el público la da el resplandor de la escena. */
  sobrio?: boolean;
  pose?: StagePose;
  z?: number;
  unit?: number;
  showLabel?: boolean;
  quality: RenderQuality;
  animate: boolean;
}) {
  const u = Math.min(1, Math.max(0.12, unit));
  const width = Math.max(pose?.width ?? 8.4, 4 * u);
  const depth = Math.max(pose?.depth ?? 3.1, 2 * u);
  const deck = pose?.height ?? 0.55 * u;
  const px = pose?.x ?? 0;
  const py = pose?.y ?? 0;
  const pz = pose?.z ?? z;
  const rotY = pose?.rotation ?? 0;
  const screenH = Math.max(3.6 * u, width * 0.42);
  const screenW = width * 0.96;
  const trussY = deck + screenH + width * 0.08;
  const led = useLedTexture(animate, sobrio);
  const truss = useMemo(() => {
    const t = trussTexture();
    if (t) t.repeat.set(Math.round(width * 4), 1);
    return t;
  }, [width]);
  const towerTex = useMemo(() => {
    const t = trussTexture()?.clone();
    if (t) {
      t.needsUpdate = true;
      t.repeat.set(1, Math.round(trussY * 5));
    }
    return t;
  }, [trussY]);
  const ts = width * 0.035;
  const ledLight = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (!ledLight.current || !animate) return;
    const t = clock.getElapsedTime();
    ledLight.current.intensity = 18 + 6 * Math.sin(t * 1.6);
  });

  const trussMat = (
    <meshStandardMaterial
      color="#c9c9cf"
      metalness={0.9}
      roughness={0.3}
      alphaMap={truss ?? undefined}
      transparent={false}
      alphaTest={0.5}
      side={THREE.DoubleSide}
    />
  );

  return (
    <group position={[px, py, pz]} rotation={[0, rotY, 0]}>
      {/* Tarima: piso negro brillante y canto con tira LED dorada. */}
      <mesh position={[0, deck / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, deck, depth]} />
        <meshStandardMaterial color={sobrio ? '#17130f' : '#0e0e10'} roughness={0.6} metalness={0.2} />
      </mesh>
      <mesh position={[0, deck + 0.004, 0]} receiveShadow>
        <boxGeometry args={[width * 0.985, 0.008, depth * 0.97]} />
        <meshStandardMaterial
          color={sobrio ? '#17120f' : '#09090a'}
          roughness={sobrio ? 0.6 : 0.18}
          metalness={sobrio ? 0 : 0.4}
          emissive={sobrio ? '#ff7fb0' : '#000'}
          emissiveIntensity={sobrio ? 0.12 : 0}
        />
      </mesh>
      <mesh position={[0, deck * 0.86, depth / 2 + 0.003]}>
        <boxGeometry args={[width, Math.max(0.012, deck * 0.06), 0.006]} />
        <meshStandardMaterial
          color="#000"
          emissive={BT.gold}
          emissiveIntensity={2.2}
          toneMapped={false}
        />
      </mesh>

      {/* Pantalla principal y marco. */}
      <mesh position={[0, deck + screenH / 2 + 0.05, -depth / 2 + 0.06]}>
        <boxGeometry args={[screenW + 0.08, screenH + 0.08, 0.06]} />
        <meshStandardMaterial color="#050505" roughness={0.7} />
      </mesh>
      <mesh position={[0, deck + screenH / 2 + 0.05, -depth / 2 + 0.095]}>
        <planeGeometry args={[screenW, screenH]} />
        <meshStandardMaterial
          color="#000"
          emissive="#ffffff"
          emissiveMap={led ?? undefined}
          emissiveIntensity={1.25}
          roughness={0.35}
          toneMapped={false}
        />
      </mesh>
      {/* Pantallas laterales (IMAG), abiertas hacia el público. */}
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[side * (width * 0.5 + screenW * 0.2), deck + screenH * 0.62, -depth * 0.2]}
          rotation={[0, -side * 0.35, 0]}
        >
          <mesh>
            <boxGeometry args={[screenW * 0.34, screenW * 0.2, 0.04]} />
            <meshStandardMaterial color="#050505" />
          </mesh>
          <mesh position={[0, 0, 0.022]}>
            <planeGeometry args={[screenW * 0.32, screenW * 0.18]} />
            <meshStandardMaterial
              color="#000"
              emissive="#ffffff"
              emissiveMap={led ?? undefined}
              emissiveIntensity={1.05}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Truss: viga superior y dos torres. */}
      <mesh position={[0, trussY, -depth * 0.1]} castShadow={quality === 'high'}>
        <boxGeometry args={[width * 1.2, ts, ts]} />
        {trussMat}
      </mesh>
      <mesh position={[0, trussY, depth * 0.32]}>
        <boxGeometry args={[width * 1.2, ts, ts]} />
        {trussMat}
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * width * 0.6, trussY / 2, -depth * 0.1]}>
          <boxGeometry args={[ts, trussY, ts]} />
          <meshStandardMaterial
            color="#c9c9cf"
            metalness={0.9}
            roughness={0.3}
            alphaMap={towerTex ?? undefined}
            alphaTest={0.5}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}

      <LineArray x={-width * 0.68} top={trussY - ts} size={width * 0.07} />
      <LineArray x={width * 0.68} top={trussY - ts} size={width * 0.07} />

      <MovingHeads
        count={quality === 'low' ? 6 : 10}
        span={width * 1.05}
        y={trussY - ts * 0.6}
        z={depth * 0.32}
        reach={trussY * (sobrio ? 2.5 : 2.6)}
        animate={animate}
        scale={width * 0.12}
        intenso={sobrio}
      />

      <spotLight
        position={[0, trussY * 1.6, depth * 1.4]}
        angle={0.55}
        penumbra={0.7}
        intensity={sobrio ? 10 : 46}
        color="#fff3dc"
        castShadow={quality !== 'low'}
        shadow-mapSize={[1024, 1024]}
      />
      {/* La pantalla ilumina de verdad a las primeras filas. */}
      {!sobrio ? (
      <pointLight
        ref={ledLight}
        position={[0, deck + screenH * 0.5, depth * 0.2]}
        intensity={18}
        color="#ffcf8a"
        distance={width * 3.2}
        decay={1.6}
      />
      ) : null}

      {showLabel && (
        <Billboard position={[0, trussY + 0.3 * u, 0]} follow>
          <Text
            fontSize={Math.max(0.2, 0.34 * u)}
            color={BT.text}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.018}
            outlineColor={BT.ink}
          >
            Escenario
          </Text>
        </Billboard>
      )}
    </group>
  );
}
