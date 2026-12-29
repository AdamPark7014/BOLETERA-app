'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { StagePose } from './ConcertStage';
import type { RenderQuality } from './quality';

/** Azar repetible: la misma tierra en cada visita (y en cada foto de prueba). */
function azar(semilla: number) {
  let s = semilla;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Tierra apisonada con huellas de llanta a lo largo. El lienzo sigue la proporción de la pista para que las huellas no se estiren. */
function texturaTierra(proporcion: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const H = 512;
  const W = Math.round(Math.min(2048, Math.max(512, H * proporcion)));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = azar(7);
  g.fillStyle = '#7a5233';
  g.fillRect(0, 0, W, H);
  // Manchas de tierra húmeda y seca.
  for (let i = 0; i < 150; i++) {
    const x = r() * W;
    const y = r() * H;
    const t = 24 + r() * 90;
    const m = g.createRadialGradient(x, y, 0, x, y, t);
    const seca = r() > 0.5;
    m.addColorStop(0, seca ? 'rgba(168,122,80,0.22)' : 'rgba(58,36,20,0.24)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = m;
    g.fillRect(x - t, y - t, t * 2, t * 2);
  }
  // Grano.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() > 0.5 ? 'rgba(196,152,106,0.28)' : 'rgba(40,24,13,0.28)';
    const t = 1 + r() * 2;
    g.fillRect(r() * W, r() * H, t, t);
  }
  // Huellas: pares de surcos que serpentean de una cabecera a la otra.
  for (let i = 0; i < 7; i++) {
    const y0 = H * (0.14 + 0.72 * r());
    const onda = 10 + r() * 34;
    const fase = r() * 6;
    for (const sep of [-7, 7]) {
      g.strokeStyle = 'rgba(44,26,14,0.42)';
      g.lineWidth = 5;
      g.setLineDash([5, 3]);
      g.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const y = y0 + sep + Math.sin((x / W) * Math.PI * 3 + fase) * onda;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  g.setLineDash([]);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Montículo de tierra: sube, tiene lomo plano y baja. `largo` va sobre el eje x; centro en el origen, base en y = 0. */
function geometriaMonticulo(largo: number, ancho: number, alto: number): THREE.BufferGeometry {
  const f = new THREE.Shape();
  f.moveTo(-largo / 2, 0);
  f.quadraticCurveTo(-largo * 0.24, alto * 0.12, -largo * 0.1, alto);
  f.lineTo(largo * 0.1, alto);
  f.quadraticCurveTo(largo * 0.24, alto * 0.12, largo / 2, 0);
  f.closePath();
  const geo = new THREE.ExtrudeGeometry(f, {
    depth: ancho,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -ancho / 2);
  return geo;
}

/**
 * Pista de tierra (`stage.kind: 'field'` con `surface: 'dirt'`): motocross, camionetas monstruo, rodeo. Ocupa el rectángulo del plano, con
 * su valla y dos montículos. Los montículos son ambiente, no el trazo real de un evento. Sin aros, marcador ni duela de básquetbol.
 */
export function PistaTierra({
  pose,
  metro,
  quality,
}: {
  pose: StagePose;
  /** Un metro en unidades del mundo. */
  metro: number;
  quality: RenderQuality;
}) {
  const w = pose.width;
  const d = pose.depth;
  const corto = Math.min(w, d);
  const alLargo = w >= d;
  const largo = alLargo ? w : d;
  const tierra = useMemo(() => texturaTierra(largo / corto), [largo, corto]);
  const alto = Math.min(3 * metro, corto * 0.12);
  const monticulo = useMemo(
    () => geometriaMonticulo(corto * 0.62, corto * 0.3, alto),
    [corto, alto]
  );
  useEffect(() => () => tierra?.dispose(), [tierra]);
  useEffect(() => () => monticulo.dispose(), [monticulo]);
  const vallaAlto = 1.1 * metro;
  const vallaGrueso = 0.35 * metro;
  return (
    // Todo se arma con lo largo sobre x; una pista más honda que ancha se gira un cuarto.
    <group
      position={[pose.x, 0, pose.z]}
      rotation={[0, pose.rotation + (alLargo ? 0 : Math.PI / 2), 0]}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} receiveShadow>
        <planeGeometry args={[largo, corto]} />
        <meshStandardMaterial
          map={tierra ?? undefined}
          color={tierra ? '#ffffff' : '#7a5233'}
          emissive="#ffffff"
          emissiveMap={tierra ?? undefined}
          emissiveIntensity={tierra ? 0.2 : 0}
          roughness={1}
        />
      </mesh>
      {[-1, 1].map((lado) => (
        <mesh
          key={`m${lado}`}
          geometry={monticulo}
          position={[lado * largo * 0.24, 0.012, 0]}
          castShadow={quality !== 'low'}
          receiveShadow
        >
          <meshStandardMaterial color="#8a5f3c" emissive="#2a1a0e" roughness={1} />
        </mesh>
      ))}
      {[-1, 1].map((lado) => (
        <group key={`v${lado}`}>
          <mesh position={[0, vallaAlto / 2, (lado * corto) / 2]}>
            <boxGeometry args={[largo + vallaGrueso, vallaAlto, vallaGrueso]} />
            <meshStandardMaterial color="#c9c6bf" emissive="#23221f" roughness={0.85} />
          </mesh>
          <mesh position={[(lado * largo) / 2, vallaAlto / 2, 0]}>
            <boxGeometry args={[vallaGrueso, vallaAlto, corto + vallaGrueso]} />
            <meshStandardMaterial color="#c9c6bf" emissive="#23221f" roughness={0.85} />
          </mesh>
        </group>
      ))}
      <spotLight
        position={[0, largo * 0.55, 0]}
        angle={0.95}
        penumbra={0.7}
        intensity={5}
        distance={largo * 2}
        color="#fff4e2"
      />
    </group>
  );
}
