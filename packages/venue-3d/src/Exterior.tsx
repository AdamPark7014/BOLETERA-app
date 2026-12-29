'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { conResplandor } from './materiales';

/** Noche a cielo abierto: estrellas y cuatro torres de luz en las esquinas. Son ambiente: no están en el plano del recinto. */
export function Exterior({
  cx,
  cz,
  rx,
  rz,
  metro,
}: {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  metro: number;
}) {
  const estrellas = useMemo(() => {
    const p: number[] = [];
    let s = 11;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 420; i++) {
      const a = r() * Math.PI * 2;
      const alto = 0.12 + r() * 0.88;
      const h = Math.sqrt(1 - alto * alto);
      p.push(Math.cos(a) * h * 110, alto * 110, Math.sin(a) * h * 110);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  }, []);
  const acero = useMemo(
    () => conResplandor(new THREE.MeshStandardMaterial({ color: '#5a6070', roughness: 0.6 })),
    []
  );
  const alto = 20 * metro;
  const torres = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => {
    const x = cx + sx! * rx * 1.04;
    const z = cz + sz! * rz * 1.04;
    return { x, z, rot: Math.atan2(cx - x, cz - z) };
  });
  return (
    <group>
      <points geometry={estrellas} frustumCulled={false} renderOrder={-9}>
        <pointsMaterial
          color="#dfe7ff"
          size={1.6}
          sizeAttenuation={false}
          transparent
          opacity={0.75}
          depthWrite={false}
          fog={false}
        />
      </points>
      {torres.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]} rotation={[0, t.rot, 0]}>
          <mesh position={[0, alto / 2, 0]} material={acero}>
            <cylinderGeometry args={[0.22 * metro, 0.42 * metro, alto, 8]} />
          </mesh>
          <group position={[0, alto, 0.3 * metro]} rotation={[0.55, 0, 0]}>
            <mesh material={acero}>
              <boxGeometry args={[4.6 * metro, 2.6 * metro, 0.3 * metro]} />
            </mesh>
            {[-1.5, -0.5, 0.5, 1.5].flatMap((x) =>
              [-0.6, 0.6].map((y) => (
                <mesh key={`${x}${y}`} position={[x * 1.05 * metro, y * metro, 0.17 * metro]}>
                  <circleGeometry args={[0.42 * metro, 14]} />
                  <meshBasicMaterial color="#fff6df" toneMapped={false} />
                </mesh>
              ))
            )}
          </group>
        </group>
      ))}
    </group>
  );
}

/** Ruedo de tierra con su barrera, para un plano con las gradas alrededor del escenario. */
export function Ruedo({
  x,
  z,
  radio,
  metro,
}: {
  x: number;
  z: number;
  radio: number;
  metro: number;
}) {
  const mats = useMemo(
    () => ({
      arena: conResplandor(new THREE.MeshStandardMaterial({ color: '#7d5f3c', roughness: 1 }), {
        ruido: 0.22,
        ruidoEscala: 1.4,
        resplandor: 0.4,
      }),
      barrera: conResplandor(
        new THREE.MeshStandardMaterial({
          color: '#7a1f1a',
          roughness: 0.75,
          side: THREE.DoubleSide,
        }),
        { ruido: 0.12, ruidoEscala: 6 }
      ),
      filo: conResplandor(new THREE.MeshStandardMaterial({ color: '#efe6d6', roughness: 0.7 })),
    }),
    []
  );
  const alto = 1.3 * metro;
  return (
    <group position={[x, 0, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]} material={mats.arena}>
        <circleGeometry args={[radio, 96]} />
      </mesh>
      <mesh position={[0, alto / 2, 0]} material={mats.barrera}>
        <cylinderGeometry args={[radio, radio, alto, 96, 1, true]} />
      </mesh>
      <mesh position={[0, alto, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.filo}>
        <torusGeometry args={[radio, 0.09 * metro, 6, 96]} />
      </mesh>
    </group>
  );
}
