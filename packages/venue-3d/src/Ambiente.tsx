'use client';

import { useMemo, useLayoutEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { luzEscenario } from './materiales';

/**
 * El resplandor del escenario (o de la cancha) sobre todo lo que lo rodea: se actualiza un solo juego de uniformes que comparten
 * butacas, gradas y público (ver `conResplandor`). Con movimiento reducido no respira.
 */
export function Resplandor({
  x,
  y,
  z,
  color,
  colorB,
  radio,
  intensidad,
  sala = 0,
  colorSala = '#ffd9a8',
  animar,
}: {
  x: number;
  y: number;
  z: number;
  color: string;
  colorB: string;
  radio: number;
  intensidad: number;
  /** Luz de sala pareja desde arriba (0 = apagada). */
  sala?: number;
  colorSala?: string;
  animar: boolean;
}) {
  useLayoutEffect(() => {
    luzEscenario.uGlowPos.value.set(x, y, z);
    luzEscenario.uGlowColor.value.set(color);
    luzEscenario.uGlowB.value.set(colorB);
    luzEscenario.uGlowK.value.set(radio, intensidad);
    luzEscenario.uSala.value.set(colorSala);
    luzEscenario.uSalaK.value = sala;
  }, [x, y, z, color, colorB, radio, intensidad, sala, colorSala]);
  useFrame(({ clock }) => {
    luzEscenario.uTime.value = animar ? clock.elapsedTime : 0;
  });
  return null;
}

/**
 * Entorno HDR pequeño de recinto, armado aquí (nada que descargar): una cúpula oscura, la pantalla del escenario al frente, los
 * costados fríos, un anillo de luces de sala cálidas arriba y el rebote del piso. Es lo que reflejan el metal, el vidrio y el piso.
 */
export function EntornoRecinto({
  stage,
  radio,
  noche,
  intensidad = 1,
}: {
  stage: { x: number; y: number; z: number };
  radio: number;
  noche: boolean;
  intensidad?: number;
}) {
  const R = Math.max(2, radio);
  const base = noche ? '#07080c' : '#cfd6df';
  const k = noche ? 1 : 0.55;
  const aros: [number, number][] = [];
  for (let i = 0; i < 10; i++) aros.push([(i / 10) * Math.PI * 2, 0.62]);
  return (
    <Environment resolution={128} frames={1} environmentIntensity={intensidad}>
      <mesh scale={R * 6}>
        <sphereGeometry args={[1, 24, 16]} />
        <meshBasicMaterial color={base} side={THREE.BackSide} />
      </mesh>
      {/* Pantalla del escenario: lo más brillante del recinto. */}
      <Lightformer
        form="rect"
        intensity={noche ? 5.5 : 1.2}
        color={noche ? '#ffcf8f' : '#ffffff'}
        position={[stage.x, stage.y + R * 0.12, stage.z - R * 0.25]}
        scale={[R * 0.9, R * 0.35, 1]}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={noche ? 2.2 : 0.5}
        color="#6a6cff"
        position={[-R * 1.1, R * 0.3, 0]}
        scale={[R * 0.9, R * 0.3, 1]}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={noche ? 1.8 : 0.5}
        color="#ff6aa8"
        position={[R * 1.1, R * 0.3, 0]}
        scale={[R * 0.9, R * 0.3, 1]}
        target={[0, 0, 0]}
      />
      {/* Luces de sala: un anillo cálido arriba. */}
      {aros.map(([a], i) => (
        <Lightformer
          key={i}
          form="circle"
          intensity={(noche ? 3.2 : 1.4) * k}
          color="#ffd9a8"
          position={[Math.cos(a) * R * 0.7, R * 0.95, Math.sin(a) * R * 0.7]}
          scale={R * 0.18}
          target={[0, 0, 0]}
        />
      ))}
      {/* Rebote del piso. */}
      <Lightformer
        form="rect"
        intensity={noche ? 0.5 : 0.8}
        color="#9a8a76"
        position={[0, -R * 0.4, 0]}
        rotation-x={Math.PI / 2}
        scale={[R * 3, R * 3, 1]}
        target={[0, 0, 0]}
      />
    </Environment>
  );
}

/**
 * Fondo en degradado (nunca un negro vacío): una esfera enorme que va del cielo del recinto al horizonte. Sin niebla ni
 * profundidad, siempre detrás de todo.
 */
export function FondoDegradado({ arriba, abajo, radio }: { arriba: string; abajo: string; radio: number }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        uniforms: { cA: { value: new THREE.Color(arriba) }, cB: { value: new THREE.Color(abajo) } },
        vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: [
          'uniform vec3 cA; uniform vec3 cB; varying vec3 vD;',
          'void main(){',
          '  float t = smoothstep(-0.25, 0.75, vD.y);',
          '  gl_FragColor = vec4(mix(cB, cA, t), 1.0);',
          '  #include <colorspace_fragment>',
          '}',
        ].join('\n'),
      }),
    [arriba, abajo]
  );
  return (
    <mesh renderOrder={-10} scale={radio} frustumCulled={false}>
      <sphereGeometry args={[1, 24, 16]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}
