'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

type Point = { x: number; y: number; z: number };

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Arranque suave, crucero y frenada larga: se siente el peso de la cámara (quíntica de Perlin). */
function smootherstep(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Lo que dura asentarse en la butaca al llegar (realista). */
const SETTLE_MS = 420;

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
  realista = false,
  metro = 1,
}: {
  /** Vuelo en arco por encima de las gradas, frenada larga y un leve asentarse al llegar. Apagado por omisión. */
  realista?: boolean;
  /** Unidades del mundo por metro (para la escala del arco y del asentarse). */
  metro?: number;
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
  const { camera, invalidate } = useThree();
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
  const settleAt = useRef(0);
  const control = useRef(new THREE.Vector3());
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

    // Arco: el punto de control sube sobre el tramo, así la cámara pasa por arriba de las gradas y cae sobre el asiento.
    const largo = startPos.current.distanceTo(endPos.current);
    control.current
      .copy(startPos.current)
      .lerp(endPos.current, 0.62)
      .add(new THREE.Vector3(0, Math.max(1.2 * metro, largo * 0.38), 0));
    settleAt.current = 0;
    startedAt.current = performance.now();
    flying.current = true;
    arrived.current = false;
    // Con el dibujo bajo demanda (nivel ligero) el vuelo pide sus propios cuadros: arranca aquí y sigue en `useFrame`.
    invalidate();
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
    invalidate,
  ]);

  useFrame(() => {
    if (flying.current || settleAt.current > 0) invalidate();
    // Asentarse: el ojo baja unos centímetros y vuelve, como quien se sienta.
    if (!flying.current && settleAt.current > 0) {
      const k = Math.min(1, (performance.now() - settleAt.current) / SETTLE_MS);
      const dy = -0.055 * metro * Math.sin(Math.PI * k) * (1 - 0.35 * k);
      camera.position.set(endPos.current.x, endPos.current.y + dy, endPos.current.z);
      if (k >= 1) {
        settleAt.current = 0;
        camera.position.copy(endPos.current);
        if (!arrived.current) {
          arrived.current = true;
          onArriveRef.current?.();
        }
      }
      return;
    }
    if (!flying.current) return;
    const elapsed = performance.now() - startedAt.current;
    const t = Math.min(1, elapsed / Math.max(1, durationMs));
    const e = realista ? smootherstep(t) : easeInOutCubic(t);
    if (realista) {
      const u = 1 - e;
      const c = control.current;
      camera.position.set(
        u * u * startPos.current.x + 2 * u * e * c.x + e * e * endPos.current.x,
        u * u * startPos.current.y + 2 * u * e * c.y + e * e * endPos.current.y,
        u * u * startPos.current.z + 2 * u * e * c.z + e * e * endPos.current.z
      );
    } else camera.position.lerpVectors(startPos.current, endPos.current, e);
    // La mirada va un poco por delante del cuerpo: gira antes de que la cámara llegue.
    lookScratch.current.lerpVectors(
      startLook.current,
      endLook.current,
      realista ? smootherstep(Math.min(1, t * 1.18)) : e
    );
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
      if (realista) {
        settleAt.current = performance.now();
        return;
      }
      if (!arrived.current) {
        arrived.current = true;
        onArriveRef.current?.();
      }
    }
  });

  return null;
}
