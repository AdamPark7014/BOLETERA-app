'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

type Point = { x: number; y: number; z: number };

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Vuela la cámara al punto de vista del asiento (1.2 s, ease in-out).
 * `target` es la base del asiento en mundo; el ojo queda a +1.2 en Y.
 */
export function SeatViewCamera({
  target,
  lookAt,
  durationMs = 1200,
  fov = 55,
  onArrive,
  from,
  reduceMotion,
}: {
  target: Point;
  lookAt?: Point;
  durationMs?: number;
  fov?: number;
  onArrive?: () => void;
  /**
   * De dónde sale el vuelo (ojo, punto que miraba y campo de visión). Con él el campo de visión también se anima; sin él, como
   * siempre: sale de donde esté la cámara y el campo de visión cambia de golpe.
   */
  from?: { eye: Point; look: Point; fov: number };
  /** `true` salta sin volar; `false` vuela aunque el sistema pida menos movimiento; sin él, lo que diga el sistema. */
  reduceMotion?: boolean;
}) {
  const { camera } = useThree();
  const fromRef = useRef(from);
  fromRef.current = from;
  const startFov = useRef(fov);
  const endFov = useRef(fov);
  const startPos = useRef(new THREE.Vector3());
  const endPos = useRef(new THREE.Vector3());
  const startLook = useRef(new THREE.Vector3());
  const endLook = useRef(new THREE.Vector3());
  const lookScratch = useRef(new THREE.Vector3());
  const startedAt = useRef(0);
  const flying = useRef(false);
  const arrived = useRef(false);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;

  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    const salida = fromRef.current;
    const reduced = reduceMotion ?? prefersReducedMotion();
    endFov.current = fov;
    startFov.current = salida && !reduced && durationMs > 0 ? salida.fov : fov;
    if (typeof persp.fov === 'number') {
      persp.fov = startFov.current;
      persp.updateProjectionMatrix();
    }

    endPos.current.set(target.x, target.y + 1.2, target.z);
    if (lookAt) {
      endLook.current.set(lookAt.x, lookAt.y, lookAt.z);
    } else {
      endLook.current.set(target.x, target.y + 0.5, target.z - 4);
    }

    if (salida) {
      startPos.current.set(salida.eye.x, salida.eye.y, salida.eye.z);
      startLook.current.set(salida.look.x, salida.look.y, salida.look.z);
    } else {
      startPos.current.copy(camera.position);
      // Dirección actual de mira (aprox. 4 u delante).
      camera.getWorldDirection(lookScratch.current);
      startLook.current.copy(camera.position).addScaledVector(lookScratch.current, 4);
    }

    if (reduced || durationMs <= 0) {
      camera.position.copy(endPos.current);
      camera.lookAt(endLook.current);
      flying.current = false;
      if (!arrived.current) {
        arrived.current = true;
        onArriveRef.current?.();
      }
      return;
    }

    startedAt.current = performance.now();
    flying.current = true;
    arrived.current = false;
  }, [
    camera,
    target.x,
    target.y,
    target.z,
    lookAt?.x,
    lookAt?.y,
    lookAt?.z,
    durationMs,
    fov,
    reduceMotion,
  ]);

  useFrame(() => {
    if (!flying.current) return;
    const elapsed = performance.now() - startedAt.current;
    const t = Math.min(1, elapsed / Math.max(1, durationMs));
    const e = easeInOutCubic(t);
    camera.position.lerpVectors(startPos.current, endPos.current, e);
    lookScratch.current.lerpVectors(startLook.current, endLook.current, e);
    camera.lookAt(lookScratch.current);
    const persp = camera as THREE.PerspectiveCamera;
    if (startFov.current !== endFov.current && typeof persp.fov === 'number') {
      persp.fov = startFov.current + (endFov.current - startFov.current) * e;
      persp.updateProjectionMatrix();
    }
    if (t >= 1) {
      flying.current = false;
      camera.position.copy(endPos.current);
      camera.lookAt(endLook.current);
      if (!arrived.current) {
        arrived.current = true;
        onArriveRef.current?.();
      }
    }
  });

  return null;
}
