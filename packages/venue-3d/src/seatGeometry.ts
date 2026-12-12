import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Piezas de una butaca de auditorio para un paso de 0.3 (se escalan por instancia):
 * tapiz (cojín y respaldo con canto redondeado) y estructura (brazos, montantes y pedestal).
 * El asiento mira a −z; el respaldo queda en +z.
 */

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function pad(w: number, h: number, thick: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, h, Math.min(w, h) * 0.22), {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  g.center();
  return g;
}

let upholstery: THREE.BufferGeometry | null = null;
let frame: THREE.BufferGeometry | null = null;

export function seatUpholsteryGeometry(): THREE.BufferGeometry {
  if (upholstery) return upholstery;
  // Cojín: placa horizontal.
  const cushion = pad(0.215, 0.19, 0.03, 0.014);
  cushion.rotateX(-Math.PI / 2);
  cushion.translate(0, 0.075, -0.01);
  // Respaldo: un poco inclinado hacia atrás.
  const back = pad(0.215, 0.235, 0.028, 0.013);
  back.rotateX(0.2);
  back.translate(0, 0.205, 0.1);
  upholstery = mergeGeometries([cushion.toNonIndexed(), back.toNonIndexed()])!;
  upholstery.computeVertexNormals();
  return upholstery;
}

export function seatFrameGeometry(): THREE.BufferGeometry {
  if (frame) return frame;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.022, 0.018, 0.2);
    arm.translate(side * 0.128, 0.14, 0.005);
    const post = new THREE.BoxGeometry(0.018, 0.13, 0.024);
    post.translate(side * 0.128, 0.075, 0.085);
    parts.push(arm, post);
  }
  const pedestal = new THREE.BoxGeometry(0.06, 0.06, 0.05);
  pedestal.translate(0, 0.03, 0.05);
  parts.push(pedestal);
  frame = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  return frame;
}

let body: THREE.BufferGeometry | null = null;
let head: THREE.BufferGeometry | null = null;

/** Persona sentada: torso con hombros y piernas al frente. */
export function personBodyGeometry(): THREE.BufferGeometry {
  if (body) return body;
  const torso = new THREE.CylinderGeometry(0.062, 0.078, 0.2, 10);
  torso.translate(0, 0.21, 0.045);
  const shoulders = new THREE.SphereGeometry(0.075, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  shoulders.scale(1.15, 0.45, 0.8);
  shoulders.translate(0, 0.3, 0.045);
  const legs = new THREE.BoxGeometry(0.13, 0.05, 0.17);
  legs.translate(0, 0.11, -0.05);
  body = mergeGeometries([torso.toNonIndexed(), shoulders.toNonIndexed(), legs.toNonIndexed()])!;
  return body;
}

export function personHeadGeometry(): THREE.BufferGeometry {
  if (head) return head;
  head = new THREE.SphereGeometry(0.048, 12, 10);
  head.scale(0.9, 1.05, 0.95);
  head.translate(0, 0.375, 0.04);
  return head;
}
