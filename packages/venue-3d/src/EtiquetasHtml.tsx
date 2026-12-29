'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { shortSectionName } from './SectionNameLabels';
import { tramosDe } from './tramos';

interface Punto {
  texto: string;
  nivel: 'grupo' | 'seccion';
  x: number;
  y: number;
  z: number;
  /** Más butacas = más prioridad al repartir el lugar. */
  peso: number;
  color: string;
  /** «Tus lugares»: va antes que todos y nada tapa la marca que señala. */
  tuyo?: boolean;
  /** Es el letrero del escenario (o de la cancha). */
  esc?: boolean;
  /** Pendiente de la gradería de la sección (cuánto sube cada fila hacia atrás) y hacia dónde mira (vector horizontal unitario). */
  m?: number;
  fx?: number;
  fz?: number;
}

interface Acum {
  x: number;
  y: number;
  z: number;
  n: number;
  color: string;
  seats: LaidOutSeat[];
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
  porColor = false,
  elegidas,
  zonas,
}: {
  /** Zonas sin butaca numerada: su letrero no sale de las butacas. */
  zonas?: readonly {
    texto: string;
    x: number;
    y: number;
    z: number;
    color: string;
    peso: number;
  }[];
  seats: LaidOutSeat[];
  /** Distancia de la cámara a la vista general: sirve para decidir qué nivel de letrero toca. */
  distanciaRef: number;
  escenario?: { x: number; y: number; z: number } | null;
  /** Lo que dice el letrero fijo: «Escenario», o «Cancha» en un partido. */
  textoEscenario?: string;
  /** Puntos del mundo que encierran el escenario (o la cancha): ningún otro letrero se pone encima de lo que ocupan en pantalla. */
  protegido?: ReadonlyArray<{ x: number; y: number; z: number }> | null;
  /** Un nivel con varios precios lleva un letrero por color: con uno solo, su punto no era el de las gradas de debajo. */
  porColor?: boolean;
  /** Butacas elegidas: con alguna, sale «Tus lugares» arriba de su marca. */
  elegidas?: ReadonlySet<string>;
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
    const acc = new Map<string, Acum>();
    for (const s of seats) {
      if (s.decorative || !s.section) continue;
      const a = acc.get(s.section);
      if (a) {
        a.x += s.px;
        a.y = Math.max(a.y, s.py);
        a.z += s.pz;
        a.n++;
        a.seats.push(s);
      } else
        acc.set(s.section, {
          x: s.px,
          y: s.py,
          z: s.pz,
          n: 1,
          color: s.color || '#c9a063',
          seats: [s],
        });
    }
    // Hacia dónde mira la gradería: al escenario (o la cancha); sin él, al centro de las butacas.
    let fxw = ex;
    let fzw = ez;
    if (fxw == null || fzw == null) {
      let sx = 0;
      let sz = 0;
      let k = 0;
      for (const a of acc.values()) {
        sx += a.x;
        sz += a.z;
        k += a.n;
      }
      fxw = k ? sx / k : 0;
      fzw = k ? sz / k : 0;
    }
    // El letrero va SOBRE una butaca de su sección (la más cercana al centro de la sección: en una gradería curva, el centro cae en el
    // pasillo de enfrente) y sabe qué tan empinada es y hacia dónde mira, para no salir cuando se la ve por detrás (solo la fachada).
    const anclar = (a: Acum) => {
      const cx = a.x / a.n;
      const cz = a.z / a.n;
      let mejor = a.seats[0]!;
      let dm = Infinity;
      for (const s of a.seats) {
        const d = (s.px - cx) ** 2 + (s.pz - cz) ** 2;
        if (d < dm) {
          dm = d;
          mejor = s;
        }
      }
      // Pendiente: altura contra distancia al foco (por mínimos cuadrados).
      let mr = 0;
      let my = 0;
      for (const s of a.seats) {
        mr += Math.hypot(s.px - fxw!, s.pz - fzw!);
        my += s.py;
      }
      mr /= a.n;
      my /= a.n;
      let cov = 0;
      let vr = 0;
      for (const s of a.seats) {
        const dr = Math.hypot(s.px - fxw!, s.pz - fzw!) - mr;
        cov += dr * (s.py - my);
        vr += dr * dr;
      }
      const pend = vr > 1e-6 ? Math.max(0, cov / vr) : 0;
      const hx = fxw! - mejor.px;
      const hz = fzw! - mejor.pz;
      const hl = Math.hypot(hx, hz) || 1;
      return { x: mejor.px, y: mejor.py, z: mejor.pz, m: pend, fx: hx / hl, fz: hz / hl };
    };
    const grupos = new Map<
      string,
      Acum & { mayor: Acum | null; texto: string; partes: (Acum & { codigo: string })[] }
    >();
    const salida: Punto[] = [];
    const vistos = new Set<string>();
    for (const [nombre, a] of acc) {
      if (a.n < 8) continue;
      const g = grupoDe(nombre);
      const clave = porColor ? `${g}|${a.color}` : g;
      const t = shortSectionName(nombre);
      const ag = grupos.get(clave);
      if (ag) {
        ag.x += a.x;
        ag.y = Math.max(ag.y, a.y / a.n);
        ag.z += a.z;
        ag.n += a.n;
        if (!ag.mayor || a.n > ag.mayor.n) ag.mayor = a;
        ag.partes.push({ ...a, codigo: t });
      } else
        grupos.set(clave, {
          texto: g,
          x: a.x,
          y: a.y / a.n,
          z: a.z,
          n: a.n,
          color: a.color,
          seats: [],
          mayor: a,
          partes: [{ ...a, codigo: t }],
        });
      if (vistos.has(`${g}|${t}`)) continue;
      vistos.add(`${g}|${t}`);
      salida.push({
        texto: t,
        nivel: 'seccion',
        ...anclar(a),
        peso: a.n,
        color: a.color,
      });
    }
    const cuantos = grupos.size;
    // Un nivel con varios precios repetía su nombre («Nivel 300» tres veces) y la lista de precios habla de secciones:
    // cada tramo seguido dice las suyas, sobre la de en medio.
    const porNivel = new Map<string, number>();
    for (const a of grupos.values()) porNivel.set(a.texto, (porNivel.get(a.texto) ?? 0) + 1);
    for (const a of grupos.values()) {
      const tramos = porColor && porNivel.get(a.texto)! > 1 ? tramosDe(a.partes) : null;
      if (tramos) {
        for (const tramo of tramos) {
          const medio = tramo.secciones[Math.floor((tramo.secciones.length - 1) / 2)]!;
          salida.push({
            texto: tramo.texto,
            nivel: 'grupo',
            ...anclar(medio),
            peso: tramo.secciones.reduce((n, x) => n + x.n, 0) + 1e6,
            color: a.color,
          });
        }
        continue;
      }
      // Un grupo (un nivel entero) es un anillo: su centro cae en el medio del recinto. El letrero va sobre su sección más grande.
      const ancla = a.mayor
        ? anclar(a.mayor)
        : { x: a.x / a.n, y: a.y, z: a.z / a.n, m: 0, fx: 0, fz: 0 };
      salida.push({
        texto: a.texto,
        nivel: 'grupo',
        ...ancla,
        // Con muchos grupos solo van los más grandes.
        peso: a.n + (cuantos > 12 ? 0 : 1e6),
        color: a.color,
      });
    }
    for (const z of zonas ?? []) {
      salida.push({ ...z, nivel: 'grupo', peso: z.peso + 1e6 }, { ...z, nivel: 'seccion' });
    }
    salida.sort((p, q) => q.peso - p.peso);
    return salida;
  }, [seats, ex, ez, porColor, zonas]);

  const tuyos = useMemo<Punto | null>(() => {
    if (!elegidas?.size) return null;
    const mias = seats.filter((s) => elegidas.has(s.id));
    if (!mias.length) return null;
    const media = (de: (s: LaidOutSeat) => number) =>
      mias.reduce((t, s) => t + de(s), 0) / mias.length;
    return {
      texto: mias.length === 1 ? 'Tu lugar' : 'Tus lugares',
      nivel: 'grupo',
      x: media((s) => s.px),
      y: media((s) => s.py),
      z: media((s) => s.pz),
      peso: 2e9,
      color: '',
      tuyo: true,
    };
  }, [seats, elegidas]);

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
      ...(tuyos ? [tuyos] : []),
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
        esc || p.tuyo
          ? 'color:#2a2113;background:rgba(243,223,174,.92);'
          : 'color:#f4f1ea;background:rgba(12,14,20,.66);border:1px solid rgba(255,255,255,.16);',
        'box-shadow:0 1px 6px rgba(0,0,0,.35);',
        'display:flex;align-items:center;gap:6px;',
      ].join('');
      if (!esc && !p.tuyo) {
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
  }, [gl, puntos, escFijo, textoEscenario, tuyos]);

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
      ...(tuyos ? [tuyos] : []),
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
      let visible =
        esc || p.tuyo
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
          // «Tus lugares» flota arriba de la marca y aparta ese hueco: ningún otro letrero la cubre.
          if (p.tuyo) {
            caja = [cx, cy - 12, 64, 56];
            cy -= 52;
          }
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
          // Visto por detrás de su gradería, el letrero caería sobre la fachada, no sobre la sección: solo sale si la cámara mira lo bastante
          // desde arriba para ver sobre la gradería (su ángulo de mirada pasa de la pendiente de la sección).
          if (!esc && p.m !== undefined) {
            const dxh = camera.position.x - p.x;
            const dzh = camera.position.z - p.z;
            if (dxh * (p.fx ?? 0) + dzh * (p.fz ?? 0) < 0) {
              const dh = Math.hypot(dxh, dzh) || 1e-3;
              if ((camera.position.y - p.y) / dh < p.m * 1.15) visible = false;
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
          if (visible && !esc && !p.tuyo) {
            if (p.nivel === 'grupo') nGrupos += 1;
            else nSecc += 1;
            if (nGrupos > (porColor ? 12 : 8) || nSecc > 14) visible = false;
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
