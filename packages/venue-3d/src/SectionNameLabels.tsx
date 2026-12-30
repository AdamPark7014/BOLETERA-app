'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BT } from './btTokens';
import type { LaidOutSeat } from './bowlLayout';

/**
 * «Platea 103» → «103»; «Nivel 300 · 305» → «305»; «Palcos primeros · Centro» → «Palcos primeros».
 * De lejos solo cabe lo corto, pero nunca se corta un nombre con puntos suspensivos.
 */
export function shortSectionName(name: string): string {
  const parts = name.split(/\s[·|–-]\s/).map((p) => p.trim());
  // El código de la sección puede venir después del nivel («Nivel 300 · 305»).
  const code = parts.find((p, i) => i > 0 && /^\d+[A-Za-z]?$/.test(p));
  if (code) return code;
  // «Platea 101 · Vista lateral»: la nota de visibilidad o el lado no van en el rótulo.
  const base = parts[0]!;
  const m = /(\d+[A-Za-z]?)$/.exec(base);
  if (m && base.length > 6) return m[1]!;
  return base;
}

const _p = new THREE.Vector3();

const centre = (name: string) => (/\s[·|–-]\s(Centro|Central)$/i.test(name) ? 1 : 0);

type Punto = readonly [number, number, number];

/**
 * Sitios para el rótulo sobre butacas de SU zona, en la fila de en medio: el centro primero y, si ahí choca con
 * otro, hacia los lados. Nunca se corre en pantalla: en una franja angosta caería sobre la zona vecina.
 */
function sitiosDeZona(
  suyas: LaidOutSeat[],
  cx: number,
  cz: number,
  focoX: number | undefined,
  focoZ: number | undefined
): LaidOutSeat[] {
  const cercana = (x: number, z: number) => {
    let mejor = suyas[0]!;
    let corta = Infinity;
    for (const s of suyas) {
      const d = Math.hypot(s.px - x, s.pz - z);
      if (d < corta) [mejor, corta] = [s, d];
    }
    return mejor;
  };
  if (focoX == null || focoZ == null) return [cercana(cx, cz)];
  // En un graderío curvo la fila de en medio es la distancia media al escenario, no el promedio de las butacas.
  const radio =
    suyas.reduce((m, s) => m + Math.hypot(s.px - focoX, s.pz - focoZ), 0) / suyas.length;
  const rumbo = Math.atan2(cx - focoX, cz - focoZ);
  const abre = suyas.reduce((m, s) => {
    const d = Math.atan2(s.px - focoX, s.pz - focoZ) - rumbo;
    return Math.max(m, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
  }, 0);
  const sitios = [0, -0.45, 0.45, -0.8, 0.8].map((parte) =>
    cercana(
      focoX + Math.sin(rumbo + parte * abre) * radio,
      focoZ + Math.cos(rumbo + parte * abre) * radio
    )
  );
  return [...new Set(sitios)];
}

/** Rótulo pintado una vez en un lienzo: letra clara con contorno oscuro, nítida a 2x. */
function labelTexture(text: string): { tex: THREE.CanvasTexture; aspect: number } {
  const H = 56;
  const font = `700 34px Archivo, "Segoe UI", system-ui, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const W = Math.ceil(probe.measureText(text).width) + 20;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(11, 11, 12, 0.92)';
  ctx.strokeText(text, W / 2, H / 2 + 1);
  ctx.fillStyle = BT.text;
  ctx.fillText(text, W / 2, H / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { tex, aspect: W / H };
}

/**
 * Nombre de cada sección flotando sobre su grada, siempre de frente a la cámara y del mismo
 * tamaño en pantalla a cualquier distancia. Es lo que vuelve el recinto un mapa: sin esto son
 * gradas de colores y hay que adivinar cuál es cuál. Son sprites (una textura por rótulo), no
 * texto 3D: cien rótulos no le cuestan cuadros al teléfono.
 */
export function SectionNameLabels({
  seats,
  seatSize = 0.3,
  max = 64,
  zonas,
  focoX,
  focoZ,
}: {
  seats: LaidOutSeat[];
  seatSize?: number;
  max?: number;
  /** Zonas sin butaca numerada (de pie): su rótulo va sobre uno de sus lugares. */
  zonas?: ReadonlyArray<{ texto: string; x: number; y: number; z: number }>;
  /** Hacia dónde mira la gradería (el escenario o la cancha): con él, el rótulo cae en la fila de en medio. */
  focoX?: number;
  focoZ?: number;
}) {
  const labels = useMemo(() => {
    const acc = new Map<string, { x: number; z: number; y: number; n: number }>();
    for (const s of seats) {
      if (s.decorative || !s.section) continue;
      const a = acc.get(s.section);
      if (a) {
        a.x += s.px;
        a.z += s.pz;
        a.y = Math.max(a.y, s.py);
        a.n++;
      } else acc.set(s.section, { x: s.px, z: s.pz, y: s.py, n: 1 });
    }
    // Un rótulo por nombre: «Palcos primeros · Derecha / Centro / Izquierda» comparten uno solo, puesto
    // sobre el tramo con más butacas, para que no se encimen tres letreros iguales.
    const seen = new Set<string>();
    const deButacas = [...acc.entries()]
      .filter(([, a]) => a.n >= 8)
      // Primero el tramo del centro (en un teatro de herradura los pisos quedan uno sobre otro al fondo y sus
      // rótulos no se enciman); después, el de más butacas.
      .sort((a, b) => centre(b[0]) - centre(a[0]) || b[1].n - a[1].n)
      .map(([name, a]) => [name, a, shortSectionName(name)] as const)
      .filter(([, , text]) => (seen.has(text) ? false : (seen.add(text), true)))
      .slice(0, max)
      .map(([name, a, text]) => {
        // Sobre una butaca de SU zona: flotando sobre el promedio, visto desde arriba, el nombre caía en la zona de enfrente.
        const suyas = seats.filter((s) => s.section === name && !s.decorative);
        const puntos: Punto[] = sitiosDeZona(suyas, a.x / a.n, a.z / a.n, focoX, focoZ).map(
          (s) => [s.px, s.py + seatSize, s.pz] as const
        );
        return { key: name, ...labelTexture(text), puntos };
      });
    const dePie = (zonas ?? []).flatMap((z) => {
      const text = shortSectionName(z.texto);
      if (seen.has(text)) return [];
      seen.add(text);
      const puntos: Punto[] = [[z.x, z.y, z.z]];
      return [{ key: `pie:${z.texto}`, ...labelTexture(text), puntos }];
    });
    return [...deButacas, ...dePie];
  }, [seats, max, seatSize, zonas, focoX, focoZ]);

  useEffect(() => () => labels.forEach((l) => l.tex.dispose()), [labels]);

  // Alto del rótulo en pantalla: 22 px (18 en teléfono). Solo se recalcula si cambia el lienzo.
  const root = useRef<THREE.Group>(null);
  const last = useRef('');
  const placedRef = useRef<number[]>([]);
  useFrame(({ camera, size }) => {
    const g = root.current;
    if (!g) return;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    const key = `${size.height}|${size.width}|${fov}|${g.children.length}`;
    const px = size.width < 600 ? 18 : 22;
    if (key !== last.current) {
      last.current = key;
      const h = (px / Math.max(1, size.height)) * 2 * Math.tan((fov * Math.PI) / 360);
      g.children.forEach((child, i) => {
        const l = labels[i];
        if (l) child.scale.set(h * l.aspect, h, 1);
      });
    }
    // Ningún rótulo encima de otro: se colocan por prioridad (la lista ya viene ordenada) y el que caería sobre
    // uno ya puesto se esconde hasta que la cámara le abra lugar. Sin esto, en un teatro de herradura los pisos
    // del fondo apilaban cuatro nombres ilegibles.
    const placed = placedRef.current;
    placed.length = 0;
    g.children.forEach((child, i) => {
      const l = labels[i];
      if (!l) return;
      const hw = (px * l.aspect) / 2 + 4;
      const hh = px / 2 + 3;
      for (const punto of l.puntos) {
        _p.set(...punto).project(camera);
        if (_p.z > 1 || Math.abs(_p.x) > 1.05 || Math.abs(_p.y) > 1.05) continue;
        const cx = (_p.x * 0.5 + 0.5) * size.width;
        const cy = (-_p.y * 0.5 + 0.5) * size.height;
        let choca = false;
        for (let k = 0; k < placed.length && !choca; k += 4) {
          choca =
            Math.abs(cx - placed[k]!) < hw + placed[k + 2]! &&
            Math.abs(cy - placed[k + 1]!) < hh + placed[k + 3]!;
        }
        if (choca) continue;
        child.position.set(...punto);
        child.visible = true;
        placed.push(cx, cy, hw, hh);
        return;
      }
      child.visible = false;
    });
  });

  if (!labels.length) return null;
  return (
    <group ref={root}>
      {labels.map((l) => (
        <sprite key={l.key} position={[...l.puntos[0]!]} renderOrder={5}>
          <spriteMaterial
            map={l.tex}
            sizeAttenuation={false}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
            transparent
          />
        </sprite>
      ))}
    </group>
  );
}
