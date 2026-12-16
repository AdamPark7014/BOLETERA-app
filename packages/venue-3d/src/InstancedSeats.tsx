'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { BT } from './btTokens';
import type { LaidOutSeat } from './bowlLayout';
import {
  personBodyGeometry,
  personHeadGeometry,
  seatFrameGeometry,
  seatUpholsteryGeometry,
} from './seatGeometry';
import { PhoneLights, pickPhones } from './PhoneLights';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _riserColor = new THREE.Color();
const _concrete = new THREE.Color('#2b2a2e');

/** Número estable por butaca para variar ropa y tono sin parpadeos entre renders. */
function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function isResale(seat: LaidOutSeat): boolean {
  const meta = (seat as { metadata?: Record<string, unknown> }).metadata;
  return meta?.resale === true || meta?.listing === true;
}

function isAccessibleSeat(seat: LaidOutSeat): boolean {
  const raw = (seat as { accessible?: boolean }).accessible;
  if (raw === true) return true;
  const meta = (seat as { metadata?: Record<string, unknown> }).metadata;
  return meta?.accessible === true || meta?.wheelchair === true || meta?.pmr === true;
}

/** Color de instancia según estado, zona, calor y selección. */
export function seatInstanceColor(
  seat: LaidOutSeat,
  selected: boolean,
  heat?: string | null
): THREE.Color {
  const blocked = seat.visibility?.blocked || seat.status === 'blocked';
  if (blocked) return _color.set(BT.inkOverlay);
  if (selected) return _color.set(BT.gold);
  if (heat) return _color.set(heat);
  // Regla de Adam (14-12-2026, «era al revés, grises ocupados, color libres»): lo libre lleva el color de su zona
  // y lo ocupado queda en gris.
  if (seat.status === 'sold' || seat.status === 'held') return _color.set(TAKEN_GRAY);
  if (isResale(seat)) return _color.set(BT.moneyOut);
  if (isAccessibleSeat(seat)) return _color.set(BT.seatAccess);
  const zone = zoneColor(seat);
  if (seat.visibility?.restrictedView) return zone.offsetHSL(0, -0.1, -0.12);
  if (seat.visibility?.premiumView) return zone.offsetHSL(0, 0.04, 0.06);
  return zone;
}

/** Gris de butaca ocupada. */
export const TAKEN_GRAY = '#4a4a50';

function zoneColor(seat: LaidOutSeat): THREE.Color {
  return _color.set(seat.color || BT.seatSoldLine);
}

/** Ropa y cabeza del público con el color de su zona, con leve variación para que se vea gente. */
export function personColors(
  zone: string | undefined,
  r: number,
  body: THREE.Color,
  head: THREE.Color
) {
  // El público va en gris (ocupado): el color queda para lo que todavía se puede comprar.
  void zone;
  const l = (((r >>> 3) % 21) - 10) / 100;
  body.set(TAKEN_GRAY).offsetHSL(0, 0, -0.06 + l);
  head.set(TAKEN_GRAY).offsetHSL(0, 0, 0.1 + l * 0.5);
}

function disabledSeat(seat: LaidOutSeat) {
  return (
    seat.status === 'sold' ||
    seat.status === 'blocked' ||
    seat.status === 'held' ||
    Boolean(seat.visibility?.blocked)
  );
}

export type InstancedSeatsProps = {
  seats: LaidOutSeat[];
  selectedIds: Set<string>;
  heatBySeat?: Map<string, string> | null;
  onToggleSeat?: (id: string) => void;
  onHoverSeat: (seat: LaidOutSeat | null) => void;
  lodAggressive?: boolean;
  /**
   * Paso entre butacas en el mundo 3D. Las piezas están hechas para ~0.3; con un recinto de
   * miles de butacas el paso es menor y sin escalar se enciman.
   */
  seatSize?: number;
  /** Dibuja la grada (escalón sólido) bajo cada butaca elevada. */
  risers?: boolean;
  /** Personas sentadas en los lugares vendidos. */
  crowd?: boolean;
  /** Teléfonos encendidos entre el público (ambiente de concierto). */
  phones?: boolean;
};

/**
 * Butacas con InstancedMesh (asiento + respaldo). Nunca un mesh React por plaza.
 */
export function InstancedSeats({
  seats,
  selectedIds,
  heatBySeat,
  onToggleSeat,
  onHoverSeat,
  lodAggressive,
  seatSize,
  risers = true,
  crowd = true,
  phones = false,
}: InstancedSeatsProps) {
  const k = Math.min(1.3, Math.max(0.06, (seatSize ?? 0.3) / 0.3));
  const riserMesh = useRef<THREE.InstancedMesh>(null);
  const seatMesh = useRef<THREE.InstancedMesh>(null);
  const backMesh = useRef<THREE.InstancedMesh>(null);
  const bodyMesh = useRef<THREE.InstancedMesh>(null);
  const headMesh = useRef<THREE.InstancedMesh>(null);
  const upholsteryGeo = useMemo(() => seatUpholsteryGeometry(), []);
  const frameGeo = useMemo(() => seatFrameGeometry(), []);
  const bodyGeo = useMemo(() => personBodyGeometry(), []);
  const headGeo = useMemo(() => personHeadGeometry(), []);
  const decoMesh = useRef<THREE.InstancedMesh>(null);

  const real = useMemo(() => seats.filter((s) => !s.decorative), [seats]);
  const deco = useMemo(() => {
    const all = seats.filter((s) => s.decorative);
    const aggressive = lodAggressive ?? false;
    if (!aggressive) return all;
    return all.filter((s) => (s.rowIndex ?? 0) <= 8);
  }, [seats, lodAggressive]);

  useLayoutEffect(() => {
    const mesh = seatMesh.current;
    const back = backMesh.current;
    if (!mesh || !back) return;
    const n = real.length;
    mesh.count = n;
    back.count = n;
    for (let i = 0; i < n; i++) {
      const seat = real[i]!;
      const selected = selectedIds.has(seat.id);
      const lift = selected ? 0.05 * k : 0;
      _dummy.position.set(seat.px, seat.py + lift, seat.pz);
      _dummy.rotation.set(seat.rotX ?? 0, seat.rotY, seat.rotZ ?? 0);
      _dummy.scale.set(k, k, k);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      back.setMatrixAt(i, _dummy.matrix);
      const heat = heatBySeat?.get(seat.id);
      seatInstanceColor(seat, selected, heat);
      mesh.setColorAt(i, _color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    back.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (back.instanceColor) back.instanceColor.needsUpdate = true;
  }, [real, selectedIds, heatBySeat, k]);

  // Gradas: un escalón sólido del piso a cada butaca elevada, del ancho de la butaca y del
  // fondo de la fila. Juntos forman las tribunas y balcones en vez de sillas flotando.
  const raised = useMemo(() => real.filter((s) => s.py > 0.2), [real]);
  useLayoutEffect(() => {
    const mesh = riserMesh.current;
    if (!mesh || !risers) return;
    const pitch = 0.3 * k;
    mesh.count = raised.length;
    for (let i = 0; i < raised.length; i++) {
      const seat = raised[i]!;
      // Palco (teatro a la italiana): losa con antepecho al frente, no una columna hasta el piso.
      const box = (seat as { metadata?: { box?: number } }).metadata?.box != null;
      // Piso alto (galería, anfiteatro): losa gruesa en voladizo, no una columna hasta el suelo. Desde fuera
      // un tambor macizo de varios metros tapa la sala; una losa deja ver los pisos como en un teatro real.
      const full = Math.max(0.02, seat.py + 0.02);
      const h = box
        ? Math.min(full, pitch * 1.3)
        : seat.py > 2.2 * k
          ? Math.min(full, pitch * 4)
          : full;
      _dummy.position.set(seat.px, seat.py + 0.02 - h / 2, seat.pz);
      _dummy.rotation.set(0, seat.rotY, 0);
      _dummy.translateZ(box ? pitch * 0.55 : pitch * 0.1);
      _dummy.scale.set(pitch * (box ? 1.5 : 1.04), h, pitch * (box ? 3.2 : 1.8));
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      // La grada toma el tono de su zona, oscurecido: de lejos se leen las zonas por color.
      // Concreto con apenas el tono de la zona: de lejos se distinguen, de cerca es grada real.
      // Cuanto más alta la grada, más concreto y menos color: un muro alto pintado de su zona se come la vista.
      _riserColor
        .set(seat.color || BT.inkRaised)
        .lerp(_concrete, Math.min(0.96, 0.76 + 0.2 * Math.min(1, seat.py / (2.2 * k))));
      mesh.setColorAt(i, _riserColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [raised, k, risers]);

  // Público en los lugares vendidos o apartados: el recinto se ve lleno donde de verdad lo está.
  const occupied = useMemo(
    () => (crowd ? real.filter((s) => s.status === 'sold' || s.status === 'held') : []),
    [real, crowd]
  );
  useLayoutEffect(() => {
    const b = bodyMesh.current;
    const h = headMesh.current;
    if (!b || !h || occupied.length === 0) return;
    b.count = occupied.length;
    h.count = occupied.length;
    for (let i = 0; i < occupied.length; i++) {
      const seat = occupied[i]!;
      const r = hash(seat.id);
      const tall = 0.92 + ((r >>> 8) % 17) / 100;
      _dummy.position.set(seat.px, seat.py, seat.pz);
      _dummy.rotation.set(
        seat.rotX ?? 0,
        seat.rotY + (((r >>> 4) % 21) - 10) / 100,
        seat.rotZ ?? 0
      );
      _dummy.scale.set(k, k * tall, k);
      _dummy.updateMatrix();
      b.setMatrixAt(i, _dummy.matrix);
      h.setMatrixAt(i, _dummy.matrix);
      personColors(seat.color, r, _color, _riserColor);
      b.setColorAt(i, _color);
      h.setColorAt(i, _riserColor);
    }
    b.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  }, [occupied, k]);

  const phonePoints = useMemo(
    () =>
      phones
        ? pickPhones(
            occupied,
            0.1,
            (s) => hash(s.id),
            (s, seed) => ({ x: s.px, y: s.py + 0.5 * k, z: s.pz, seed: seed >>> 10 })
          )
        : [],
    [occupied, phones, k]
  );

  useLayoutEffect(() => {
    const mesh = decoMesh.current;
    if (!mesh) return;
    const n = deco.length;
    mesh.count = n;
    for (let i = 0; i < n; i++) {
      const seat = deco[i]!;
      _dummy.position.set(seat.px, seat.py + 0.05, seat.pz);
      _dummy.rotation.set(seat.rotX ?? 0, seat.rotY, seat.rotZ ?? 0);
      _dummy.scale.set(k, k, k);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      _color.set(seat.color || BT.inkRaised);
      mesh.setColorAt(i, _color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [deco, k]);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // Un arrastre para girar la vista no es un clic: sin esto, mirar alrededor elegía asientos sin querer.
    if (e.delta > 6) return;
    const id = e.instanceId;
    if (id == null || id < 0 || id >= real.length) return;
    const seat = real[id]!;
    if (disabledSeat(seat)) return;
    onToggleSeat?.(seat.id);
  };

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const id = e.instanceId;
    if (id == null || id < 0 || id >= real.length) return;
    const seat = real[id]!;
    if (disabledSeat(seat)) {
      onHoverSeat(null);
      return;
    }
    onHoverSeat(seat);
    document.body.style.cursor = 'pointer';
  };

  const onOut = () => {
    onHoverSeat(null);
    document.body.style.cursor = 'auto';
  };

  return (
    <group>
      {risers && raised.length > 0 ? (
        <instancedMesh
          ref={riserMesh}
          args={[undefined, undefined, raised.length]}
          receiveShadow
          frustumCulled={false}
          raycast={() => null}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial roughness={0.88} metalness={0.05} />
        </instancedMesh>
      ) : null}
      <instancedMesh
        ref={decoMesh}
        args={[undefined, undefined, Math.max(deco.length, 1)]}
        frustumCulled
        raycast={() => null}
      >
        <boxGeometry args={[0.2, 0.08, 0.22]} />
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>

      <instancedMesh
        ref={seatMesh}
        args={[undefined, undefined, Math.max(real.length, 1)]}
        castShadow
        frustumCulled
        onClick={onClick}
        onPointerOver={onOver}
        onPointerOut={onOut}
      >
        <primitive object={upholsteryGeo} attach="geometry" />
        {/* Terciopelo: brillo suave en el borde, como tela con pelo. */}
        <meshPhysicalMaterial
          roughness={0.78}
          metalness={0}
          sheen={0.6}
          sheenRoughness={0.6}
          sheenColor="#ffffff"
        />
      </instancedMesh>

      <instancedMesh
        ref={backMesh}
        args={[undefined, undefined, Math.max(real.length, 1)]}
        frustumCulled
        raycast={() => null}
      >
        <primitive object={frameGeo} attach="geometry" />
        <meshStandardMaterial color="#1a1a1c" roughness={0.38} metalness={0.75} />
      </instancedMesh>

      {occupied.length > 0 ? (
        <>
          <instancedMesh
            ref={bodyMesh}
            args={[undefined, undefined, occupied.length]}
            frustumCulled={false}
            raycast={() => null}
          >
            <primitive object={bodyGeo} attach="geometry" />
            <meshStandardMaterial roughness={0.92} />
          </instancedMesh>
          <instancedMesh
            ref={headMesh}
            args={[undefined, undefined, occupied.length]}
            frustumCulled={false}
            raycast={() => null}
          >
            <primitive object={headGeo} attach="geometry" />
            <meshStandardMaterial roughness={0.7} />
          </instancedMesh>
          <PhoneLights points={phonePoints} size={0.04 * k} />
        </>
      ) : null}
    </group>
  );
}
