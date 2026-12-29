'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { StagePose } from './ConcertStage';
import { conResplandor } from './materiales';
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

/** Qué tan alto está el terreno en (x, z), en metros: dos mesetas para saltar, lomas seguidas y tierra dispareja. Cero en la valla. */
function relieve(x: number, z: number, largo: number, corto: number): number {
  const suave = (t: number) => {
    const k = Math.min(1, Math.max(0, t));
    return k * k * (3 - 2 * k);
  };
  // Meseta: rampa, lomo plano y caída.
  const meseta = (cx: number, cz: number, l: number, a: number, h: number) =>
    h *
    suave((l / 2 - Math.abs(x - cx)) / (l * 0.32)) *
    suave((a / 2 - Math.abs(z - cz)) / (a * 0.12));
  const alto = Math.min(3.2, corto * 0.1);
  let y = Math.max(
    meseta(-largo * 0.27, 0, corto * 0.62, corto * 0.36, alto),
    meseta(largo * 0.27, 0, corto * 0.62, corto * 0.36, alto)
  );
  // Lomas seguidas al centro y peralte en las dos cabeceras.
  const enLomas = suave((largo * 0.1 - Math.abs(x)) / 2) * suave((corto * 0.2 - Math.abs(z)) / 1.5);
  y = Math.max(y, enLomas * 0.9 * (0.5 + 0.5 * Math.cos((x / (largo * 0.2)) * Math.PI * 8)));
  const r = Math.hypot((Math.abs(x) - largo * 0.41) * 1.25, z) / (corto * 0.34);
  if (Math.abs(x) > largo * 0.41) y = Math.max(y, 1.5 * suave(1 - Math.abs(r - 1) * 4));
  y += 0.09 * (Math.sin(x * 1.7 + z * 0.9) + Math.sin(z * 2.3 - x * 0.6)) + 0.1;
  const orilla = Math.min(largo / 2 - Math.abs(x), corto / 2 - Math.abs(z));
  return Math.max(0, y) * suave(orilla / 1.5);
}

function geometriaTerreno(largo: number, corto: number, metro: number, fino: boolean) {
  const paso = fino ? 0.7 : 1.3;
  const geo = new THREE.PlaneGeometry(
    largo,
    corto,
    Math.min(220, Math.ceil(largo / metro / paso)),
    Math.min(90, Math.ceil(corto / metro / paso))
  );
  geo.rotateX(-Math.PI / 2);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = relieve(p.getX(i) / metro, p.getZ(i) / metro, largo / metro, corto / metro);
    p.setY(i, y * metro);
    // La cresta, seca y clara; lo bajo, húmedo.
    const c = 0.78 + Math.min(0.5, y * 0.16);
    col.set([c, c, c], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pista de tierra (`stage.kind: 'field'` con `surface: 'dirt'`): motocross, camionetas monstruo, rodeo. Ocupa el rectángulo del plano, con
 * su valla, rampas y lomas. El relieve es ambiente, no el trazo real de un evento. Sin aros, marcador ni duela de básquetbol.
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
  const terreno = useMemo(
    () => geometriaTerreno(largo, corto, metro, quality !== 'low'),
    [largo, corto, metro, quality]
  );
  const suelo = useMemo(
    () =>
      conResplandor(
        new THREE.MeshStandardMaterial({
          map: tierra ?? undefined,
          color: tierra ? '#a79c90' : '#7a5233',
          vertexColors: true,
          roughness: 1,
        }),
        { ruido: 0.18, ruidoEscala: 5, resplandor: 0.5 }
      ),
    [tierra]
  );
  useEffect(() => () => tierra?.dispose(), [tierra]);
  useEffect(() => () => terreno.dispose(), [terreno]);
  const vallaAlto = 1.1 * metro;
  const vallaGrueso = 0.35 * metro;
  return (
    // Todo se arma con lo largo sobre x; una pista más honda que ancha se gira un cuarto.
    <group
      position={[pose.x, 0, pose.z]}
      rotation={[0, pose.rotation + (alLargo ? 0 : Math.PI / 2), 0]}
    >
      <mesh geometry={terreno} material={suelo} position={[0, 0.012, 0]} receiveShadow />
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
