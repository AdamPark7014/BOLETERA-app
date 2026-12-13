'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Billboard, Text } from '@react-three/drei';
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

/**
 * Nombre de cada sección flotando sobre su grada, siempre de frente a la cámara. Es lo que
 * vuelve el recinto un mapa: sin esto son gradas de colores y hay que adivinar cuál es cuál.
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
        text: shortSectionName(name),
        x: a.x / a.n,
        y: a.y,
        z: a.z / a.n,
      }));
  }, [seats, max]);

  // El rótulo mide lo mismo en pantalla (≈13 px) a cualquier distancia: legible desde arriba y sin
  // letras gigantes al acercarse.
  const root = useRef<THREE.Group>(null);
  const _v = useRef(new THREE.Vector3());
  useFrame(({ camera, size: viewport }) => {
    const g = root.current;
    if (!g) return;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    const perPx = (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(1, viewport.height);
    const px = viewport.width < 600 ? 11 : 13;
    for (const child of g.children) {
      const d = camera.position.distanceTo(child.getWorldPosition(_v.current));
      child.scale.setScalar(Math.max(seatSize * 1.2, px * perPx * d));
    }
  });

  if (!labels.length) return null;
  return (
    <group ref={root}>
      {labels.map((l) => (
        <Billboard key={l.key} position={[l.x, l.y + Math.max(0.25, seatSize * 3), l.z]} follow>
          <Text
            fontSize={1}
            color={BT.text}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.14}
            outlineColor={BT.ink}
            outlineOpacity={0.92}
            fontWeight={700}
            renderOrder={5}
            material-depthTest={false}
            material-toneMapped={false}
          >
            {l.text}
          </Text>
        </Billboard>
      ))}
    </group>
  );
}
