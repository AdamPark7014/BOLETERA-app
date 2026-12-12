'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
/** Pantallas de teléfono: casi blancas, unas frías y otras cálidas (flash y pantalla). */
const TONES = ['#e8f1ff', '#ffffff', '#cfe0ff', '#fff1d6'];

export type PhonePoint = { x: number; y: number; z: number; seed: number };

/**
 * Teléfonos en alto entre el público: puntos de luz que el brillo (bloom) convierte en el mar de
 * lucecitas de un concierto. Una sola malla instanciada; titilan con el tiempo sin tocar la CPU
 * por luz (se anima la opacidad del material y unas cuantas se encienden y apagan por grupos).
 */
export function PhoneLights({
  points,
  size,
  animate = true,
}: {
  points: PhonePoint[];
  /** Lado del punto de luz en unidades del mundo. */
  size: number;
  animate?: boolean;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        toneMapped: false,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    []
  );
  const geo = useMemo(() => new THREE.SphereGeometry(0.5, 6, 4), []);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    m.count = points.length;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(size);
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
      // Intensidad > 1 para que el bloom las haga brillar.
      _color.set(TONES[p.seed % TONES.length]!).multiplyScalar(2.2 + (p.seed % 7) * 0.25);
      m.setColorAt(i, _color);
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [points, size]);

  useFrame(({ clock }) => {
    if (!animate) return;
    material.opacity = 0.78 + Math.sin(clock.elapsedTime * 1.7) * 0.12;
  });

  if (points.length === 0) return null;
  return (
    <instancedMesh
      ref={mesh}
      args={[geo, material, Math.max(1, points.length)]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}

/** Elige de forma estable qué personas levantan el teléfono (aprox. `share` del público). */
export function pickPhones<T>(
  items: T[],
  share: number,
  seedOf: (item: T, index: number) => number,
  place: (item: T, seed: number) => PhonePoint
): PhonePoint[] {
  const out: PhonePoint[] = [];
  const cut = Math.round(share * 1000);
  for (let i = 0; i < items.length; i++) {
    const seed = seedOf(items[i]!, i);
    if (seed % 1000 < cut) out.push(place(items[i]!, seed));
  }
  return out;
}
