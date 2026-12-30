'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ZonaColocada } from '@boletera/venue-engine';
import { conResplandor } from './materiales';
import type { GaZone3D, MapToWorld } from './StandingCrowd';

/** Un lugar ya puesto en el mundo: posición y hacia dónde mira. */
export type LugarEnMundo = { x: number; y: number; z: number; rot: number };

/**
 * Los lugares de cada zona, en el orden en que se ocupan (de adelante hacia atrás, con un azar fijo para que no se llene en bloque).
 * Las zonas no van numeradas: cuáles se ven ocupados es un dibujo del total vendido, no lugares reales.
 */
export function lugaresEnMundo(
  colocadas: readonly ZonaColocada[],
  aMundo: MapToWorld
): Map<string, LugarEnMundo[]> {
  const out = new Map<string, LugarEnMundo[]>();
  for (const z of colocadas) {
    const lista: { l: LugarEnMundo; orden: number }[] = [];
    let i = 0;
    for (const [f, fila] of z.filas.entries())
      for (const tramo of fila.tramos)
        for (const l of tramo.lugares) {
          const azar = ((Math.imul(++i, 2654435761) >>> 0) % 1000) / 1000;
          lista.push({
            orden: f / z.filas.length + azar * 0.8,
            l: {
              x: (l.x - aMundo.cx) * aMundo.scale,
              y: fila.alto * aMundo.scale,
              z: (l.y - aMundo.cy) * aMundo.scale,
              rot: Math.atan2(l.fx, l.fy),
            },
          });
        }
    lista.sort((a, b) => a.orden - b.orden);
    out.set(
      z.id,
      lista.map((x) => x.l)
    );
  }
  return out;
}

/** Gradería de una zona: huella, contrahuella, costados y muro de atrás de cada fila, en una sola malla. */
function geometriaGrada(z: ZonaColocada, aMundo: MapToWorld): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const P = ([x, y]: [number, number], alto: number): [number, number, number] => [
    (x - aMundo.cx) * aMundo.scale,
    alto * aMundo.scale,
    (y - aMundo.cy) * aMundo.scale,
  ];
  const cara = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    tono: number
  ) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) col.push(tono, tono, tono);
  };
  const mezcla = (a: [number, number], b: [number, number], t: number): [number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  z.filas.forEach((fila, i) => {
    const h = fila.alto;
    const ultima = i === z.filas.length - 1;
    // El escalón de una fila tapa el de atrás: basta bajar hasta la fila anterior.
    const pie = i === 0 ? 0 : z.filas[i - 1]!.alto;
    for (const t of fila.piso) {
      const n = t.frente.length;
      for (let k = 0; k + 1 < n; k++) {
        const [f0, f1, a0, a1] = [t.frente[k]!, t.frente[k + 1]!, t.atras[k]!, t.atras[k + 1]!];
        cara(P(f0, h), P(f1, h), P(a1, h), P(a0, h), 1);
        cara(P(f0, pie), P(f1, pie), P(f1, h), P(f0, h), 0.6);
        if (!ultima) continue;
        // Fachada de atrás: entrepaños con su columna y un pretil claro arriba.
        const largo = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
        const vanos = Math.max(1, Math.round(largo / (z.paso * 9)));
        for (let q = 0; q < vanos; q++) {
          const [v0, v1] = [mezcla(a0, a1, q / vanos), mezcla(a0, a1, (q + 1) / vanos)];
          const c = mezcla(v0, v1, 0.16);
          const tope = h - z.paso * 1.1;
          cara(P(v0, 0), P(c, 0), P(c, tope), P(v0, tope), 1.25);
          cara(P(c, 0), P(v1, 0), P(v1, tope), P(c, tope), 0.62);
          cara(P(v0, tope), P(v1, tope), P(v1, h), P(v0, h), 1.7);
        }
      }
      cara(P(t.frente[0]!, 0), P(t.atras[0]!, 0), P(t.atras[0]!, h), P(t.frente[0]!, h), 0.7);
      const [fu, au] = [t.frente[n - 1]!, t.atras[n - 1]!];
      cara(P(fu, 0), P(au, 0), P(au, h), P(fu, h), 0.7);
    }
    // Pasillos: escalera clara, un dedo arriba del piso de la fila.
    const sobre = h + z.paso * 0.05;
    for (const t of fila.pasillos)
      for (let k = 0; k + 1 < t.frente.length; k++) {
        const [f0, f1, a0, a1] = [t.frente[k]!, t.frente[k + 1]!, t.atras[k]!, t.atras[k + 1]!];
        cara(P(f0, sobre), P(f1, sobre), P(a1, sobre), P(a0, sobre), 1.9);
        cara(P(f0, pie), P(f1, pie), P(f1, sobre), P(f0, sobre), 1.1);
      }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // Las caras se ven por los dos lados; las huellas siempre miran hacia arriba para que la luz de la sala les pegue.
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nor.count; i++) if (nor.getY(i) < -0.5) nor.setY(i, -nor.getY(i));
  return geo;
}

/** Asiento de grada: base y respaldo bajo. De un paso de 1 × 1; se escala al tamaño real de cada zona. */
function asientoDeGrada() {
  const base = new THREE.BoxGeometry(0.8, 0.16, 0.72);
  base.translate(0, 0.62, 0.04);
  const respaldo = new THREE.BoxGeometry(0.8, 0.62, 0.12);
  respaldo.rotateX(-0.14);
  respaldo.translate(0, 0.95, -0.36);
  return mergeGeometries([base, respaldo])!;
}

/** Lugar de pie: una loseta en el piso. */
function losetaDePie() {
  const g = new THREE.BoxGeometry(0.7, 0.1, 0.7);
  g.translate(0, 0.05, 0);
  return g;
}

const _d = new THREE.Object3D();
const _c = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

/** Un cuadrito por lugar, del color de su zona; los vendidos, apagados. Las gradas llevan además su escalonado. */
export function LugaresZona({
  zonas,
  colocadas,
  lugares,
  aMundo,
  ocupado,
  vivo = false,
  colorOcupacion,
  onPickZone,
}: {
  zonas: readonly GaZone3D[];
  colocadas: readonly ZonaColocada[];
  lugares: ReadonlyMap<string, LugarEnMundo[]>;
  aMundo: MapToWorld;
  /** Color de un lugar vendido. */
  ocupado: string;
  /** Dibujo realista: su luz cálida lava los tonos claros; se aviva el color para que sea el de la lista de precios. */
  vivo?: boolean;
  /** Capa «Ocupación»: la zona entera toma el color de qué tan llena está. */
  colorOcupacion?: (ratio: number) => string;
  onPickZone?: (zone: GaZone3D) => void;
}) {
  const deGrada = useRef<THREE.InstancedMesh>(null);
  const dePie = useRef<THREE.InstancedMesh>(null);
  const formas = useMemo(() => ({ grada: asientoDeGrada(), pie: losetaDePie() }), []);
  const matLugar = useMemo(
    () =>
      conResplandor(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.02 }), {
        resplandor: 0.35,
      }),
    []
  );
  const matGrada = useMemo(
    () =>
      conResplandor(
        new THREE.MeshStandardMaterial({
          color: '#383a42',
          vertexColors: true,
          roughness: 0.92,
          side: THREE.DoubleSide,
        }),
        { ruido: 0.12, ruidoEscala: 3, resplandor: 0.3 }
      ),
    []
  );
  const gradas = useMemo(
    () =>
      colocadas.filter((z) => z.grada).map((z) => ({ id: z.id, geo: geometriaGrada(z, aMundo) })),
    [colocadas, aMundo]
  );
  useEffect(() => () => gradas.forEach((g) => g.geo.dispose()), [gradas]);
  const total = useMemo(() => {
    let grada = 0;
    let pie = 0;
    for (const z of colocadas) {
      if (z.grada) grada += z.total;
      else pie += z.total;
    }
    return { grada, pie };
  }, [colocadas]);

  useLayoutEffect(() => {
    const i = { grada: 0, pie: 0 };
    const mallas = { grada: deGrada.current, pie: dePie.current };
    for (const c of colocadas) {
      const zona = zonas.find((z) => z.id === c.id);
      const tipo = c.grada ? 'grada' : 'pie';
      const malla = mallas[tipo];
      if (!malla || !zona) continue;
      const paso = c.paso * aMundo.scale;
      const fondo = Math.min(c.fondo * aMundo.scale, paso * 1.35);
      const razon = zona.capacity > 0 ? zona.sold / zona.capacity : 0;
      const libre = colorOcupacion ? colorOcupacion(razon) : (zona.color ?? '#c9a063');
      (lugares.get(c.id) ?? []).forEach((l, k) => {
        _d.position.set(l.x, l.y + 0.014, l.z);
        _d.rotation.set(0, l.rot, 0);
        _d.scale.set(paso, paso, c.grada ? fondo * 0.82 : paso);
        _d.updateMatrix();
        malla.setMatrixAt(i[tipo], _d.matrix);
        const vendido = !colorOcupacion && k < zona.sold;
        _c.set(vendido ? ocupado : libre);
        if (vivo && !vendido) {
          _c.getHSL(_hsl);
          _c.setHSL(_hsl.h, Math.min(1, _hsl.s * 1.6), _hsl.l * 0.8);
        }
        // Una variación mínima entre lugares: de lejos se cuentan, no se funden en una mancha.
        _c.multiplyScalar(0.48 + (((k * 7919) % 100) / 100) * 0.1);
        malla.setColorAt(i[tipo]++, _c);
      });
    }
    for (const t of ['grada', 'pie'] as const) {
      const m = mallas[t];
      if (!m) continue;
      m.count = i[t];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [zonas, colocadas, lugares, aMundo, ocupado, vivo, colorOcupacion]);

  return (
    <group>
      {gradas.map((g) => {
        const zona = zonas.find((z) => z.id === g.id);
        return (
          <mesh
            key={g.id}
            geometry={g.geo}
            receiveShadow
            onClick={
              onPickZone && zona
                ? (e) => {
                    e.stopPropagation();
                    onPickZone(zona);
                  }
                : undefined
            }
            onPointerOver={
              onPickZone ? () => void (document.body.style.cursor = 'pointer') : undefined
            }
            onPointerOut={onPickZone ? () => void (document.body.style.cursor = '') : undefined}
          >
            <primitive object={matGrada} attach="material" />
          </mesh>
        );
      })}
      {/* El toque lo recibe la grada o el piso de la zona: buscar entre miles de lugares en cada movimiento trababa el teléfono. */}
      {total.grada > 0 ? (
        <instancedMesh
          key={`g${total.grada}`}
          ref={deGrada}
          args={[formas.grada, matLugar, total.grada]}
          frustumCulled={false}
          raycast={() => null}
        />
      ) : null}
      {total.pie > 0 ? (
        <instancedMesh
          key={`p${total.pie}`}
          ref={dePie}
          args={[formas.pie, matLugar, total.pie]}
          frustumCulled={false}
          raycast={() => null}
        />
      ) : null}
    </group>
  );
}
