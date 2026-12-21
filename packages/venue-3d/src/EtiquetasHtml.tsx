'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { shortSectionName } from './SectionNameLabels';

interface Punto {
  texto: string;
  nivel: 'grupo' | 'seccion';
  x: number;
  y: number;
  z: number;
  /** Más butacas = más prioridad al repartir el lugar. */
  peso: number;
  color: string;
  /** Es el letrero del escenario (o de la cancha). */
  esc?: boolean;
}

/** «Gradería 1er nivel · 103» → grupo «1er nivel»; sección «103». */
function grupoDe(nombre: string): string {
  const base = nombre.split(/\s[·|–-]\s/)[0]!.trim();
  return base.replace(/^Gradería\s+/i, '').replace(/^Platea\s+/i, 'Platea ');
}

/**
 * Letreros en HTML: nítidos a cualquier densidad, pocos y según el zoom, no texto pegado a la escena.
 *  - De lejos solo los grupos grandes (nivel, platea, palcos).
 *  - Al acercarse, el número de cada sección; ninguno encima de otro.
 *  - Muy cerca, ninguno: se ve la butaca, no un rótulo.
 * Se mueven por `transform` desde `useFrame`, sin pasar por React en cada cuadro.
 */
export function EtiquetasHtml({
  seats,
  distanciaRef,
  escenario,
  textoEscenario = 'Escenario',
  protegido,
}: {
  seats: LaidOutSeat[];
  /** Distancia de la cámara a la vista general: sirve para decidir qué nivel de letrero toca. */
  distanciaRef: number;
  escenario?: { x: number; y: number; z: number } | null;
  /** Lo que dice el letrero fijo: «Escenario», o «Cancha» en un partido. */
  textoEscenario?: string;
  /** Puntos del mundo que encierran el escenario (o la cancha): ningún otro letrero se pone encima de lo que ocupan en pantalla. */
  protegido?: ReadonlyArray<{ x: number; y: number; z: number }> | null;
}) {
  const { gl } = useThree();
  // El escenario llega como objeto nuevo en cada render: se fija por valores para no rehacer los letreros (y su aparición).
  const ex = escenario?.x;
  const ey = escenario?.y;
  const ez = escenario?.z;
  const escFijo = useMemo(
    () => (ex == null || ey == null || ez == null ? null : { x: ex, y: ey, z: ez }),
    [ex, ey, ez]
  );
  const capa = useRef<HTMLDivElement | null>(null);
  const nodos = useRef<HTMLDivElement[]>([]);

  const puntos = useMemo(() => {
    const acc = new Map<string, { x: number; y: number; z: number; n: number; color: string }>();
    for (const s of seats) {
      if (s.decorative || !s.section) continue;
      const a = acc.get(s.section);
      if (a) {
        a.x += s.px;
        a.y = Math.max(a.y, s.py);
        a.z += s.pz;
        a.n++;
      } else acc.set(s.section, { x: s.px, y: s.py, z: s.pz, n: 1, color: s.color || '#c9a063' });
    }
    const grupos = new Map<string, { x: number; y: number; z: number; n: number; color: string }>();
    const salida: Punto[] = [];
    const vistos = new Set<string>();
    for (const [nombre, a] of acc) {
      if (a.n < 8) continue;
      const g = grupoDe(nombre);
      const ag = grupos.get(g);
      if (ag) {
        ag.x += a.x;
        ag.y = Math.max(ag.y, a.y / a.n);
        ag.z += a.z;
        ag.n += a.n;
      } else grupos.set(g, { x: a.x, y: a.y / a.n, z: a.z, n: a.n, color: a.color });
      const t = shortSectionName(nombre);
      if (vistos.has(`${g}|${t}`)) continue;
      vistos.add(`${g}|${t}`);
      salida.push({
        texto: t,
        nivel: 'seccion',
        x: a.x / a.n,
        y: a.y / a.n,
        z: a.z / a.n,
        peso: a.n,
        color: a.color,
      });
    }
    const cuantos = grupos.size;
    for (const [g, a] of grupos) {
      salida.push({
        texto: g,
        nivel: 'grupo',
        x: a.x / a.n,
        y: a.y,
        z: a.z / a.n,
        // Con muchos grupos solo van los más grandes.
        peso: a.n + (cuantos > 12 ? 0 : 1e6),
        color: a.color,
      });
    }
    salida.sort((p, q) => q.peso - p.peso);
    return salida;
  }, [seats]);

  // Capa DOM sobre el lienzo.
  useEffect(() => {
    const host = gl.domElement.parentElement;
    if (!host) return;
    const div = document.createElement('div');
    div.setAttribute('aria-hidden', 'true');
    div.style.cssText =
      'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2;font-family:Archivo,"Segoe UI",system-ui,sans-serif;';
    host.appendChild(div);
    capa.current = div;
    const lista: HTMLDivElement[] = [];
    const todos: Punto[] = [
      ...puntos,
      ...(escFijo
        ? [
            {
              texto: textoEscenario,
              esc: true,
              nivel: 'grupo' as const,
              x: escFijo.x,
              y: escFijo.y,
              z: escFijo.z,
              peso: 1e9,
              color: '#f3dfae',
            },
          ]
        : []),
    ];
    for (const p of todos) {
      const el = document.createElement('div');
      const esc = p.esc === true;
      el.textContent = p.texto;
      el.style.cssText = [
        'position:absolute;left:0;top:0;will-change:transform;white-space:nowrap;opacity:0;',
        'transition:opacity .18s ease;',
        'padding:3px 9px 3px 8px;border-radius:999px;',
        'font-size:11px;line-height:14px;font-weight:600;letter-spacing:.03em;',
        esc
          ? 'color:#2a2113;background:rgba(243,223,174,.92);'
          : 'color:#f4f1ea;background:rgba(12,14,20,.66);border:1px solid rgba(255,255,255,.16);',
        'box-shadow:0 1px 6px rgba(0,0,0,.35);',
        'display:flex;align-items:center;gap:6px;',
      ].join('');
      if (!esc) {
        const punto = document.createElement('span');
        punto.style.cssText = `width:6px;height:6px;border-radius:50%;background:${p.color};flex:none;`;
        el.prepend(punto);
      }
      el.dataset.nivel = esc ? 'escenario' : p.nivel;
      div.appendChild(el);
      lista.push(el);
    }
    nodos.current = lista;
    return () => {
      div.remove();
      capa.current = null;
      nodos.current = [];
    };
  }, [gl, puntos, escFijo, textoEscenario]);

  const _v = useMemo(() => new THREE.Vector3(), []);
  const colocados = useRef<number[]>([]);
  useFrame(({ camera, size }) => {
    const lista = nodos.current;
    if (!lista.length) return;
    // Qué nivel toca según qué tan cerca está la cámara de la vista general.
    const rel = camera.position.y / Math.max(1e-3, distanciaRef);
    // Con la cámara ya cerca de las butacas no va ningún letrero: tapaba lo que se quiere tocar.
    const fase = rel > 0.62 ? 'lejos' : rel > 0.3 ? 'medio' : 'cerca';
    const todos: Punto[] = [
      ...puntos,
      ...(escFijo
        ? [
            {
              texto: textoEscenario,
              esc: true,
              nivel: 'grupo' as const,
              x: escFijo.x,
              y: escFijo.y,
              z: escFijo.z,
              peso: 1e9,
              color: '',
            },
          ]
        : []),
    ];
    // El escenario va primero en prioridad.
    const orden = todos.map((_, i) => i).sort((a, b) => todos[b]!.peso - todos[a]!.peso);
    const colocado = colocados.current;
    colocado.length = 0;
    let nGrupos = 0;
    let nSecc = 0;
    for (const i of orden) {
      const p = todos[i]!;
      const el = lista[i];
      if (!el) continue;
      const esc = p.esc === true;
      let visible = esc
        ? fase !== 'cerca'
        : p.nivel === 'grupo'
          ? fase === 'lejos'
          : fase === 'medio';
      if (visible) {
        _v.set(p.x, p.y, p.z).project(camera);
        if (_v.z > 1) visible = false;
        else {
          let cx = (_v.x * 0.5 + 0.5) * size.width;
          let cy = (-_v.y * 0.5 + 0.5) * size.height;
          const w = el.offsetWidth || 60;
          const h = 20;
          // Lo que ocupa el escenario (o la cancha) en pantalla: el letrero se pone arriba de eso, nunca encima.
          let caja: [number, number, number, number] | null = null;
          if (esc && protegido && protegido.length > 0) {
            let x0 = Infinity;
            let x1 = -Infinity;
            let y0 = Infinity;
            let y1 = -Infinity;
            for (const q of protegido) {
              _v.set(q.x, q.y, q.z).project(camera);
              const px = (_v.x * 0.5 + 0.5) * size.width;
              const py = (-_v.y * 0.5 + 0.5) * size.height;
              x0 = Math.min(x0, px);
              x1 = Math.max(x1, px);
              y0 = Math.min(y0, py);
              y1 = Math.max(y1, py);
            }
            if (x1 > x0 && y1 > y0) {
              caja = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
              cx = caja[0];
              cy = y0 - h / 2 - 8;
              if (cy - h / 2 < 10) cy = y1 + h / 2 + 8;
            }
          }
          // El letrero entero tiene que caber en el cuadro (con margen): el que se cortaría en el borde se oculta.
          if (
            cx - w / 2 < 10 ||
            cx + w / 2 > size.width - 10 ||
            cy - h / 2 < 10 ||
            cy + h / 2 > size.height - 10
          )
            visible = false;
          for (let k = 0; k < colocado.length; k += 4) {
            if (
              Math.abs(cx - colocado[k]!) < (w + colocado[k + 2]!) / 2 + 6 &&
              Math.abs(cy - colocado[k + 1]!) < (h + colocado[k + 3]!) / 2 + 4
            ) {
              visible = false;
              break;
            }
          }
          if (visible && !esc) {
            if (p.nivel === 'grupo') nGrupos += 1;
            else nSecc += 1;
            if (nGrupos > 8 || nSecc > 14) visible = false;
          }
          if (visible) {
            colocado.push(cx, cy, w, h);
            if (caja) colocado.push(caja[0], caja[1], caja[2], caja[3]);
            el.style.transform = `translate(${Math.round(cx - w / 2)}px,${Math.round(cy - h / 2)}px)`;
          }
        }
      }
      el.style.opacity = visible ? '1' : '0';
    }
  });
  return null;
}
