'use client';

import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';

type PuntoMundo = { px: number; py: number; pz: number };
type Traza = { muestras: number[][]; techo?: number; metro?: number };

const _dir = new THREE.Vector3();

/**
 * Solo para las pruebas: si la página tiene `window.__btTraza = { muestras: [] }`, cada cuadro anota la cámara (hora, posición, hacia dónde
 * mira, campo de visión), la distancia a la cabeza más cercana de la gente sentada, la altura de la butaca más cercana (para medir la altura
 * de los ojos) y el techo de la sala. Sin esa variable no hace nada (una lectura por cuadro).
 */
export function TrazaCamara({
  gente,
  butacas,
  techo,
  metro,
}: {
  /** Quien lleva a alguien sentado (sus cabezas). */
  gente: readonly PuntoMundo[];
  /** Todas las butacas (para la altura del piso bajo la cámara). */
  butacas: readonly PuntoMundo[];
  techo: number;
  metro: number;
}) {
  const cabezas = useRef<Float32Array | null>(null);
  useFrame(({ camera }) => {
    const tz =
      typeof window !== 'undefined'
        ? (window as unknown as { __btTraza?: Traza }).__btTraza
        : undefined;
    if (!tz) return;
    tz.techo = techo;
    tz.metro = metro;
    if (!cabezas.current) {
      const a = new Float32Array(gente.length * 3);
      gente.forEach((g, i) => {
        a[i * 3] = g.px;
        a[i * 3 + 1] = g.py + 1.1 * metro;
        a[i * 3 + 2] = g.pz;
      });
      cabezas.current = a;
    }
    const p = camera.position;
    let dMin = Infinity;
    const c = cabezas.current;
    for (let i = 0; i < c.length; i += 3) {
      const dx = c[i]! - p.x;
      const dy = c[i + 1]! - p.y;
      const dz = c[i + 2]! - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < dMin) dMin = d2;
    }
    let pyPiso = 0;
    let dPlano = Infinity;
    for (const b of butacas) {
      const dx = b.px - p.x;
      const dz = b.pz - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < dPlano) {
        dPlano = d2;
        pyPiso = b.py;
      }
    }
    camera.getWorldDirection(_dir);
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 0;
    tz.muestras.push([
      performance.now(),
      p.x,
      p.y,
      p.z,
      _dir.x,
      _dir.y,
      _dir.z,
      Math.sqrt(dMin),
      pyPiso,
      fov,
    ]);
  });
  return null;
}
