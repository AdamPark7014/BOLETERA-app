import type { SeatMapLook } from '@boletera/shared';
import * as THREE from 'three';

/** Cómo es por dentro el recinto real: colores de butacas, muros, techo y telón (ver `SeatMapLook`). */
export type AspectoRecinto = SeatMapLook;

/** Lo que mide un tablero de la textura del muro, en metros. */
export const TABLERO_M = 6;

function lienzo(w: number, h: number) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? { c, g } : null;
}

function textura(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Muro de paneles del color del recinto, con juntas y un tono distinto en cada uno; `acento` pinta uno de cada cuatro. */
export function texturaMuro(color: string, acento?: string): THREE.CanvasTexture | null {
  const l = lienzo(512, 512);
  if (!l) return null;
  const { c, g } = l;
  const tonos = [0.94, 1, 0.88, 0.97];
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    const base = new THREE.Color(acento && i === 2 ? acento : color).multiplyScalar(tonos[i]!);
    const d = g.createLinearGradient(x, 0, x + 128, 0);
    d.addColorStop(0, `#${base.clone().multiplyScalar(0.82).getHexString()}`);
    d.addColorStop(0.5, `#${base.getHexString()}`);
    d.addColorStop(1, `#${base.clone().multiplyScalar(0.9).getHexString()}`);
    g.fillStyle = d;
    g.fillRect(x, 0, 128, 512);
    g.fillStyle = 'rgba(0,0,0,0.42)';
    g.fillRect(x, 0, 3, 512);
  }
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, 254, 512, 3);
  return textura(c);
}

/** Tela con pliegues del color del telón, en sombra hacia arriba y hacia el piso. */
export function texturaTela(color: string, pliegues = 9): THREE.CanvasTexture | null {
  const l = lienzo(256, 64);
  if (!l) return null;
  const { c, g } = l;
  const base = new THREE.Color(color);
  for (let x = 0; x < 256; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 2 * pliegues);
    g.fillStyle = `#${base
      .clone()
      .multiplyScalar(0.35 + v * 0.75)
      .getHexString()}`;
    g.fillRect(x, 0, 1, 64);
  }
  const d = g.createLinearGradient(0, 0, 0, 64);
  d.addColorStop(0, 'rgba(0,0,0,0.55)');
  d.addColorStop(0.3, 'rgba(0,0,0,0.05)');
  d.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = d;
  g.fillRect(0, 0, 256, 64);
  return textura(c);
}

/** Un arco de la galería de una plaza de toros: muro, vano oscuro y la teja encima. */
export function texturaArcos(color: string): THREE.CanvasTexture | null {
  const l = lienzo(256, 256);
  if (!l) return null;
  const { c, g } = l;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#1d120c';
  g.beginPath();
  g.moveTo(36, 256);
  g.lineTo(36, 150);
  g.arc(128, 150, 92, Math.PI, 0);
  g.lineTo(220, 256);
  g.closePath();
  g.fill();
  g.fillStyle = '#9c4527';
  g.fillRect(0, 0, 256, 40);
  for (let x = 0; x < 256; x += 16) {
    g.fillStyle = 'rgba(40,12,4,0.45)';
    g.fillRect(x, 0, 4, 40);
  }
  return textura(c);
}

/**
 * Cuánto muro hay a cada lado del escenario: distancia desde `p` hasta la elipse de la sala sobre la dirección `giro` (el eje x del
 * escenario). Cero si `p` queda fuera de la sala.
 */
export function anchoHastaMuro(
  b: { cx: number; cz: number; rx: number; rz: number },
  p: { x: number; z: number },
  giro: number
): { izq: number; der: number } {
  const dx = Math.cos(giro) / b.rx;
  const dz = -Math.sin(giro) / b.rz;
  const ox = (p.x - b.cx) / b.rx;
  const oz = (p.z - b.cz) / b.rz;
  const A = dx * dx + dz * dz;
  const B = ox * dx + oz * dz;
  const C = ox * ox + oz * oz - 1;
  if (C >= 0) return { izq: 0, der: 0 };
  const r = Math.sqrt(B * B - A * C);
  return { izq: (B + r) / A, der: (r - B) / A };
}

/** ¿El público rodea al escenario? Más de una quinta parte de los lugares queda detrás de él: no lleva telón ni boca de escena. */
export function escenarioRodeado(
  lugares: readonly { px: number; pz: number }[],
  pose: { x: number; z: number; depth: number; rotation?: number }
): boolean {
  if (lugares.length === 0) return false;
  const rot = pose.rotation ?? 0;
  let detras = 0;
  for (const s of lugares) {
    const haciaPublico = (s.px - pose.x) * Math.sin(rot) + (s.pz - pose.z) * Math.cos(rot);
    if (haciaPublico < -pose.depth / 2) detras++;
  }
  return detras / lugares.length > 0.2;
}
