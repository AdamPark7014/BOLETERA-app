'use client';

import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { correccionDe, proyeccionCorregida } from './proyeccionVertical';

const _dir = new THREE.Vector3();

/**
 * Endereza las verticales de la vista general (la pantalla del escenario deja de salir en trapecio): corrige la convergencia vertical en la
 * proyección de la cámara, cada cuadro y después de los controles (ver `proyeccionVertical.ts`). Solo cámaras en perspectiva.
 * Corre con prioridad 0: después del control de órbita (−1) y antes de los efectos (1), que son quienes dibujan.
 */
export function CorreccionVertical({ fraccion = 0.85 }: { fraccion?: number }) {
  const { camera } = useThree();
  // Al irse (vista desde un asiento, otra cámara), la proyección vuelve a la de siempre.
  useEffect(
    () => () => {
      if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera)
        (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    },
    [camera]
  );
  useFrame(({ camera }) => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam.isPerspectiveCamera) return;
    // Proyección limpia (sin la corrección del cuadro anterior).
    cam.updateProjectionMatrix();
    cam.getWorldDirection(_dir);
    const inclinacion = Math.asin(Math.min(1, Math.max(-1, -_dir.y)));
    const k = correccionDe((inclinacion * 180) / Math.PI, fraccion);
    if (!(k > 0)) return;
    const P = proyeccionCorregida(
      cam.projectionMatrix.elements,
      inclinacion,
      (cam.fov * Math.PI) / 180,
      k
    );
    cam.projectionMatrix.fromArray(P);
    // El rayo de un toque se arma con la inversa: debe corresponder a lo que se dibuja.
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  });
  return null;
}
