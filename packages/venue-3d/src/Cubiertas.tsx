'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { texturaArcos } from './aspectoSala';
import type { VenueBounds } from './VenueArchitecture';

/**
 * Lona de medio punto sobre el público, con sus arcos de acero. La tela solo se pinta por dentro: desde arriba quedan los arcos y se ve
 * el plano completo.
 */
export function Lona({
  b,
  giro,
  color,
  metro,
}: {
  b: VenueBounds;
  /** Hacia dónde mira el escenario: la lona corre en ese sentido. */
  giro: number;
  color: string;
  metro: number;
}) {
  const s = Math.abs(Math.sin(giro));
  const c = Math.abs(Math.cos(giro));
  const medio = (b.rx * c + b.rz * s) * 1.04;
  const largo = (b.rz * c + b.rx * s) * 1.7;
  const alto = Math.max(b.top + 8 * metro, Math.min(medio * 0.5, 20 * metro));
  const tela = useMemo(() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true, -Math.PI / 2, Math.PI);
    g.rotateX(-Math.PI / 2);
    g.scale(medio, alto, largo);
    return g;
  }, [medio, alto, largo]);
  const arcos = useMemo(() => {
    const n = Math.max(3, Math.round(largo / (9 * metro)));
    const curva = new THREE.CatmullRomCurve3(
      Array.from({ length: 33 }, (_, i) => {
        const a = (i / 32) * Math.PI;
        return new THREE.Vector3(Math.cos(a) * medio, Math.sin(a) * alto, 0);
      })
    );
    const uno = new THREE.TubeGeometry(curva, 48, 0.16 * metro, 5);
    const todos = Array.from({ length: n + 1 }, (_, i) =>
      uno.clone().translate(0, 0, (i / n - 0.5) * largo)
    );
    const g = mergeGeometries(todos)!;
    todos.forEach((t) => t.dispose());
    uno.dispose();
    return g;
  }, [medio, alto, largo, metro]);
  useEffect(
    () => () => {
      tela.dispose();
      arcos.dispose();
    },
    [tela, arcos]
  );
  return (
    <group position={[b.cx, 0, b.cz]} rotation={[0, giro, 0]}>
      <mesh geometry={tela}>
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.12}
          roughness={0.95}
          side={THREE.BackSide}
        />
      </mesh>
      <mesh geometry={arcos}>
        <meshStandardMaterial
          color="#c9ced6"
          emissive="#c9ced6"
          emissiveIntensity={0.18}
          roughness={0.6}
        />
      </mesh>
    </group>
  );
}

/** Galería de arcos con teja detrás de la última fila de una plaza de toros. Se pinta por dentro, como los muros de la sala. */
export function Arqueria({
  x,
  z,
  radio,
  piso,
  color,
}: {
  x: number;
  z: number;
  radio: number;
  /** Altura de la última fila. */
  piso: number;
  color: string;
}) {
  const alto = radio * 0.13;
  const mapa = useMemo(() => {
    const t = texturaArcos(color);
    if (t) t.repeat.set(Math.max(12, Math.round((Math.PI * 2 * radio) / alto)), 1);
    return t;
  }, [color, radio, alto]);
  useEffect(() => () => mapa?.dispose(), [mapa]);
  return (
    <mesh position={[x, piso + alto / 2, z]} scale={[radio, 1, radio]}>
      <cylinderGeometry args={[1, 1, alto, 96, 1, true]} />
      <meshStandardMaterial
        map={mapa ?? undefined}
        emissive="#ffffff"
        emissiveMap={mapa ?? undefined}
        emissiveIntensity={0.3}
        roughness={0.9}
        side={THREE.BackSide}
      />
    </mesh>
  );
}
