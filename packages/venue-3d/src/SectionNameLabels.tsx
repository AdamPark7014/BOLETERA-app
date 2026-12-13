'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BT } from './btTokens';
import type { LaidOutSeat } from './bowlLayout';

/** «Platea 103» → «103»; «Palco Oro» se queda igual. De lejos solo cabe lo corto. */
export function shortSectionName(name: string): string {
  // «Platea 101 · Vista lateral»: la nota de visibilidad no va en el rótulo.
  const base = name.split(/\s[·|–-]\s/)[0]!.trim();
  const m = /(\d+[A-Za-z]?)$/.exec(base);
  if (m && base.length > 6) return m[1]!;
  return base.length > 14 ? `${base.slice(0, 13)}…` : base;
}

/** Rótulo pintado una vez en un lienzo: letra clara con contorno oscuro, nítida a 2x. */
function labelTexture(text: string): { tex: THREE.CanvasTexture; aspect: number } {
  const H = 56;
  const font = `700 34px Archivo, "Segoe UI", system-ui, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const W = Math.ceil(probe.measureText(text).width) + 20;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(11, 11, 12, 0.92)';
  ctx.strokeText(text, W / 2, H / 2 + 1);
  ctx.fillStyle = BT.text;
  ctx.fillText(text, W / 2, H / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { tex, aspect: W / H };
}

/**
 * Nombre de cada sección flotando sobre su grada, siempre de frente a la cámara y del mismo
 * tamaño en pantalla a cualquier distancia. Es lo que vuelve el recinto un mapa: sin esto son
 * gradas de colores y hay que adivinar cuál es cuál. Son sprites (una textura por rótulo), no
 * texto 3D: cien rótulos no le cuestan cuadros al teléfono.
 */
export function SectionNameLabels({
  seats,
  seatSize = 0.3,
  max = 64,
}: {
  seats: LaidOutSeat[];
  seatSize?: number;
  max?: number;
}) {
  const labels = useMemo(() => {
    const acc = new Map<string, { x: number; z: number; y: number; n: number }>();
    for (const s of seats) {
      if (s.decorative || !s.section) continue;
      const a = acc.get(s.section);
      if (a) {
        a.x += s.px;
        a.z += s.pz;
        a.y = Math.max(a.y, s.py);
        a.n++;
      } else acc.set(s.section, { x: s.px, z: s.pz, y: s.py, n: 1 });
    }
    return [...acc.entries()]
      .filter(([, a]) => a.n >= 8)
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, max)
      .map(([name, a]) => ({
        key: name,
        ...labelTexture(shortSectionName(name)),
        x: a.x / a.n,
        y: a.y + Math.max(0.25, seatSize * 3),
        z: a.z / a.n,
      }));
  }, [seats, max, seatSize]);

  useEffect(() => () => labels.forEach((l) => l.tex.dispose()), [labels]);

  // Alto del rótulo en pantalla: 22 px (18 en teléfono). Solo se recalcula si cambia el lienzo.
  const root = useRef<THREE.Group>(null);
  const last = useRef('');
  useFrame(({ camera, size }) => {
    const g = root.current;
    if (!g) return;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    const key = `${size.height}|${size.width}|${fov}|${g.children.length}`;
    if (key === last.current) return;
    last.current = key;
    const px = size.width < 600 ? 18 : 22;
    const h = (px / Math.max(1, size.height)) * 2 * Math.tan((fov * Math.PI) / 360);
    g.children.forEach((child, i) => {
      const l = labels[i];
      if (l) child.scale.set(h * l.aspect, h, 1);
    });
  });

  if (!labels.length) return null;
  return (
    <group ref={root}>
      {labels.map((l) => (
        <sprite key={l.key} position={[l.x, l.y, l.z]} renderOrder={5}>
          <spriteMaterial
            map={l.tex}
            sizeAttenuation={false}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
            transparent
          />
        </sprite>
      ))}
    </group>
  );
}
