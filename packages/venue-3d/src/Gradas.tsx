'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { construirGradas, type Malla } from './gradasGeometria';
import { conResplandor } from './materiales';

function aGeometria(m: Malla): THREE.BufferGeometry | null {
  if (m.idx.length === 0) return null;
  // Una cara sin área deja su normal en cero; al normalizarla da un valor inválido y el resplandor lo extiende como un cuadro negro que
  // tapa medio recinto (pasaba en el Estadio Tlahuicole).
  for (let i = 0; i < m.nor.length; i += 3)
    if (m.nor[i] === 0 && m.nor[i + 1] === 0 && m.nor[i + 2] === 0) m.nor[i + 1] = 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.nor), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.col), 3));
  const grande = m.pos.length / 3 > 65535;
  g.setIndex(
    grande
      ? new THREE.BufferAttribute(new Uint32Array(m.idx), 1)
      : new THREE.BufferAttribute(new Uint16Array(m.idx), 1)
  );
  g.computeBoundingSphere();
  return g;
}

/**
 * La gradería de verdad: escalones corridos por fila, pasillos, muros, losas, parapetos y vomitorios (ver `gradas.ts`).
 * Cinco materiales y cinco llamadas de dibujo, sin importar cuántas butacas haya.
 */
export function Gradas({
  seats,
  m,
  seatSize,
}: {
  seats: LaidOutSeat[];
  m: number;
  seatSize: number;
}) {
  const datos = useMemo(
    () =>
      construirGradas(seats, {
        m,
        seatSize,
      }),
    [seats, m, seatSize]
  );
  const geos = useMemo(
    () => ({
      concreto: aGeometria(datos.concreto),
      pasillo: aGeometria(datos.pasillo),
      luz: aGeometria(datos.luz),
      vidrio: aGeometria(datos.vidrio),
      boca: aGeometria(datos.boca),
    }),
    [datos]
  );
  const mats = useMemo(
    () => ({
      concreto: conResplandor(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
        { ruido: 0.08, ruidoEscala: 1.2 / m }
      ),
      pasillo: conResplandor(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }),
        { ruido: 0.12, ruidoEscala: 3 / m }
      ),
      luz: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      vidrio: new THREE.MeshStandardMaterial({
        color: '#a9c1d1',
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      boca: new THREE.MeshBasicMaterial({ color: '#040405' }),
    }),
    [m]
  );
  useEffect(
    () => () => {
      Object.values(geos).forEach((g) => g?.dispose());
      Object.values(mats).forEach((x) => x.dispose());
    },
    [geos, mats]
  );
  return (
    <group>
      {geos.concreto ? <mesh geometry={geos.concreto} material={mats.concreto} /> : null}
      {geos.pasillo ? <mesh geometry={geos.pasillo} material={mats.pasillo} /> : null}
      {geos.boca ? <mesh geometry={geos.boca} material={mats.boca} /> : null}
      {geos.luz ? <mesh geometry={geos.luz} material={mats.luz} /> : null}
      {/* El vidrio de los parapetos ya no se dibuja: de cerca (recinto chico) se leía como una franja clara sobre la gente. El pasamanos tampoco: sin el vidrio quedaba como una línea dorada suelta sobre la pista. */}
    </group>
  );
}
