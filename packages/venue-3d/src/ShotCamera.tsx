'use client';

import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SeatViewCamera } from './SeatViewCamera';
import { aimSeatView, aimSeatViewRealista, seatViewMaxPolar } from './seatViewAim';

type Point = { x: number; y: number; z: number };

/**
 * Radio de «mirar alrededor»: el ojo gira sobre un punto a 5 cm, así al voltear el comprador casi no se mueve
 * del asiento (con un radio grande, girar 180° lo sacaba de la butaca).
 */
const LOOK_RADIUS = 0.05;
const TURN_MS = 650;

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const FOV_SENTADO_MAX = 70;
const FOV_SENTADO_MIN = 38;

/**
 * Vuela a una toma (asiento, arriba, de lado) y, al llegar, deja mover la vista:
 * - `first`: desde el asiento se mira alrededor (360° a los lados, arriba y abajo con tope), para ver y elegir los
 *   lugares de atrás o de los lados. Antes la cámara quedaba fija mirando al escenario y solo se podía «avanzar».
 * - `orbit`: desde arriba o de lado se gira y acerca alrededor del punto que se mira.
 * `turnToken` cambia → voltea 180° (botón «Mirar atrás», útil en el teléfono).
 */
export function ShotCamera({
  target,
  lookAt,
  fov,
  durationMs,
  look,
  turnToken = 0,
  onUserInteract,
  from,
  reduceMotion,
  onArrived,
  minOrbitDistance = 4,
  realista = false,
  metro = 1,
  respaldoDeFrente,
  anchoPantalla,
}: {
  /** Realista: ancho (unidades del mundo) de la pantalla del escenario; el lente se cierra hasta que ella llena el ancho del cuadro. */
  anchoPantalla?: number;
  realista?: boolean;
  metro?: number;
  /** Realista: cuántos grados bajo el horizonte queda el borde de arriba del respaldo de enfrente, visto desde ese ojo. */
  respaldoDeFrente?: (ojo: Point) => number | undefined;
  target: Point;
  lookAt?: Point;
  fov?: number;
  durationMs?: number;
  look: 'first' | 'orbit';
  turnToken?: number;
  onUserInteract?: () => void;
  /** De dónde sale el vuelo (ver `SeatViewCamera`). Sin él, de donde esté la cámara. */
  from?: { eye: Point; look: Point; fov: number };
  reduceMotion?: boolean;
  /** Avisa cuando la cámara ya llegó y el control quedó listo para mover la vista. */
  onArrived?: () => void;
  /** Lo más cerca que se puede acercar en `orbit` (por omisión 4). */
  minOrbitDistance?: number;
}) {
  const { camera, size, invalidate } = useThree();
  // El encuadre del asiento se calcula para un cuadro de 1.6:1. En el teléfono (cuadro angosto) ese mismo ángulo
  // cortaba el escenario a los lados: se abre lo necesario para que quepa igual de ancho.
  const aspect = size.width / Math.max(1, size.height);
  const distEscenario = lookAt ? Math.hypot(lookAt.x - target.x, lookAt.z - target.z) : 0;
  const fovSentado =
    realista && look === 'first' && fov && anchoPantalla && distEscenario > 1e-3
      ? Math.min(
          FOV_SENTADO_MAX,
          Math.max(
            FOV_SENTADO_MIN,
            (2 * Math.atan((anchoPantalla * 0.55) / distEscenario / Math.max(0.3, aspect)) * 180) / Math.PI
          )
        )
      : null;
  const fitFov =
    fovSentado ??
    (look === 'first' && fov && aspect < 1.6
      ? Math.min(
          realista ? FOV_SENTADO_MAX : 78,
          (Math.atan((Math.tan((fov * Math.PI) / 360) * 1.6) / Math.max(0.4, aspect)) * 360) /
            Math.PI
        )
      : fov);
  // Desde un nivel alto el escenario queda muy abajo del ojo: se baja la mirada para que el techo no se coma el cuadro
  // (ver `seatViewAim.ts`). Se calcula con el mismo campo de visión con el que se dibuja.
  const eyeAt = { x: target.x, y: target.y + 1.2, z: target.z };
  const aimedLookAt =
    look === 'first' && lookAt
      ? realista
        ? aimSeatViewRealista(eyeAt, lookAt, Math.min(FOV_SENTADO_MAX, fitFov ?? 50), respaldoDeFrente?.(eyeAt))
        : aimSeatView(eyeAt, lookAt, fitFov ?? 50)
      : lookAt;
  const [orbitTarget, setOrbitTarget] = useState<[number, number, number] | null>(null);
  const [maxPolar, setMaxPolar] = useState(Math.PI * 0.7);
  const [baseDistance, setBaseDistance] = useState(10);
  // drei no exporta un tipo estable del control; solo se usa object/target/update.
  const ref = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const turn = useRef<{ from: number; to: number; at: number } | null>(null);
  const lastTurn = useRef(turnToken);

  const onArrive = () => {
    if (look === 'first') {
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const t = camera.position.clone().addScaledVector(dir, LOOK_RADIUS);
      // Si arranca mirando más abajo del tope de siempre, el tope se abre un poco más allá (sin tirón en el primer arrastre).
      setMaxPolar(seatViewMaxPolar((Math.asin(Math.max(-1, Math.min(1, dir.y))) * 180) / Math.PI));
      setOrbitTarget([t.x, t.y, t.z]);
    } else {
      const t = lookAt ?? { x: 0, y: 0, z: 0 };
      setBaseDistance(camera.position.distanceTo(new THREE.Vector3(t.x, t.y, t.z)));
      setOrbitTarget([t.x, t.y, t.z]);
    }
    onArrived?.();
  };

  // Voltear: el ojo gira 180° alrededor del punto de mira, con la misma curva que el vuelo.
  useEffect(() => {
    if (turnToken === lastTurn.current) return;
    lastTurn.current = turnToken;
    const ctrl = ref.current;
    if (!ctrl || look !== 'first') return;
    // Ángulo de la mirada (del ojo al punto que se mira) en el piso.
    const from = Math.atan2(
      ctrl.target.x - ctrl.object.position.x,
      ctrl.target.z - ctrl.object.position.z
    );
    turn.current = { from, to: from + Math.PI, at: performance.now() };
    invalidate();
  }, [turnToken, look, invalidate]);

  useFrame(() => {
    const t = turn.current;
    const ctrl = ref.current;
    if (!t || !ctrl) return;
    invalidate();
    const k = Math.min(1, (performance.now() - t.at) / TURN_MS);
    const angle = t.from + (t.to - t.from) * easeInOutCubic(k);
    const eye = ctrl.object.position as THREE.Vector3;
    const tgt = ctrl.target as THREE.Vector3;
    const r = Math.max(1e-3, Math.hypot(eye.x - tgt.x, eye.z - tgt.z));
    // Se gira el punto de mira alrededor del ojo (no al revés): el comprador se queda en su lugar.
    tgt.set(eye.x + Math.sin(angle) * r, tgt.y, eye.z + Math.cos(angle) * r);
    ctrl.update();
    if (k >= 1) turn.current = null;
  });

  return (
    <>
      <SeatViewCamera
        target={target}
        lookAt={aimedLookAt}
        fov={fitFov}
        durationMs={durationMs}
        onArrive={onArrive}
        from={from}
        reduceMotion={reduceMotion}
        realista={realista}
        metro={metro}
      />
      {orbitTarget ? (
        look === 'first' ? (
          <OrbitControls
            ref={ref}
            target={orbitTarget}
            enablePan={false}
            enableZoom={false}
            // Arrastrar «toma» la escena: deslizar a la derecha mira a la izquierda, como en un visor 360°.
            rotateSpeed={-0.32}
            minPolarAngle={Math.PI * 0.28}
            maxPolarAngle={maxPolar}
            enableDamping
            dampingFactor={0.12}
            onStart={onUserInteract}
          />
        ) : (
          <OrbitControls
            ref={ref}
            target={orbitTarget}
            enablePan={false}
            minDistance={Math.max(minOrbitDistance, baseDistance * 0.45)}
            maxDistance={baseDistance * 1.6}
            minPolarAngle={0.05}
            maxPolarAngle={Math.PI / 2.2}
            enableDamping
            dampingFactor={0.08}
            onStart={onUserInteract}
          />
        )
      ) : null}
    </>
  );
}
