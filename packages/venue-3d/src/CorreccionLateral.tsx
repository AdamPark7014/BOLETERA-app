'use client';

import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { giroLateral, proyeccionLateral } from './proyeccionVertical';

const _dir = new THREE.Vector3();
const _eje = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Sentado de lado, la pantalla del escenario salía con las orillas muy inclinadas (perspectiva, no giro de la cámara: la cámara no rota sobre
 * su eje). Se gira la proyección hacia la pared de la pantalla y se desplaza la imagen (ver `proyeccionLateral`): las horizontales de la pared
 * quedan casi horizontales y el escenario sigue al centro. Solo la vista desde un asiento del dibujo realista. Corre con prioridad 0:
 * después del control de órbita y antes de los efectos que dibujan.
 */
export function CorreccionLateral({
  pantalla,
}: {
  /** Centro de la pantalla en el mundo y giro del escenario sobre la vertical. */
  pantalla: { x: number; z: number; giro: number };
}) {
  const { camera } = useThree();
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
    cam.updateProjectionMatrix();
    cam.getWorldDirection(_dir);
    // Normal de la pared (horizontal) hacia el lado de la cámara: la pared queda en sentido contrario.
    let nx = Math.sin(pantalla.giro);
    let nz = Math.cos(pantalla.giro);
    if (nx * (cam.position.x - pantalla.x) + nz * (cam.position.z - pantalla.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const inclinacion = (Math.asin(Math.min(1, Math.max(-1, _dir.y))) * 180) / Math.PI;
    const giro = giroLateral({ x: _dir.x, z: _dir.z }, { x: -nx, z: -nz }, inclinacion);
    if (!(Math.abs(giro) > 1e-4)) return;
    // La vertical del mundo vista desde la cámara.
    _eje.set(0, 1, 0).applyQuaternion(_q.copy(cam.quaternion).invert()).normalize();
    const P = proyeccionLateral(cam.projectionMatrix.elements, [_eje.x, _eje.y, _eje.z], giro);
    cam.projectionMatrix.fromArray(P);
    // El rayo de un toque se arma con la inversa: debe corresponder a lo que se dibuja.
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  });
  return null;
}
