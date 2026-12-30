'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { TABLERO_M, texturaMuro, texturaTela, type AspectoRecinto } from './aspectoSala';

/** Dónde va el muro del frente: fracción del fondo del escenario, desde su centro hacia el público. */
export const BOCA_FONDO = 0.1;

/** Un rectángulo de muro con su textura a escala (en metros). */
function placa(x0: number, x1: number, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const p = g.attributes.position!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / TABLERO_M, p.getY(i) / TABLERO_M);
  return g;
}

/**
 * Muro del frente de la sala con el hueco del escenario, su marco y el telón recogido. Medidas en metros, en el marco local del
 * escenario. Solo tiene cara hacia el público: visto por detrás no tapa.
 */
export function BocaEscena({
  aspecto,
  Wm,
  z,
  piso,
  dintel,
  techo,
  izq,
  der,
}: {
  aspecto: AspectoRecinto;
  Wm: number;
  z: number;
  /** Alto de la tarima. */
  piso: number;
  /** Altura del hueco del escenario. */
  dintel: number;
  techo: number;
  /** Muro disponible a cada lado, desde el centro del escenario. */
  izq: number;
  der: number;
}) {
  const medio = Wm / 2 + 0.4;
  const alto = Math.min(dintel, techo - 0.6);
  const muros = useMemo(() => {
    const l: THREE.BufferGeometry[] = [];
    if (izq > medio + 0.3) l.push(placa(-izq, -medio, 0, techo));
    if (der > medio + 0.3) l.push(placa(medio, der, 0, techo));
    l.push(placa(-medio, medio, alto, techo));
    return l;
  }, [izq, der, medio, alto, techo]);
  const mapa = useMemo(
    () => texturaMuro(aspecto.wall ?? '#2a2a2e', aspecto.accent),
    [aspecto.wall, aspecto.accent]
  );
  const color = aspecto.curtain ?? '#17171c';
  const tela = useMemo(() => texturaTela(color, 6), [color]);
  const cenefa = useMemo(() => texturaTela(color, 24), [color]);
  useEffect(() => () => muros.forEach((g) => g.dispose()), [muros]);
  useEffect(() => () => mapa?.dispose(), [mapa]);
  useEffect(
    () => () => {
      tela?.dispose();
      cenefa?.dispose();
    },
    [tela, cenefa]
  );
  const caida = Math.max(1.2, Wm * 0.1);
  const altoCenefa = Math.min(1.6, (alto - piso) * 0.14);
  return (
    <group position={[0, 0, z]}>
      {muros.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial
            map={mapa ?? undefined}
            emissive="#ffffff"
            emissiveMap={mapa ?? undefined}
            emissiveIntensity={0.3}
            roughness={0.85}
          />
        </mesh>
      ))}
      {[-1, 1].map((lado) => (
        <mesh key={lado} position={[lado * (medio - caida / 2), (piso + alto) / 2, -0.25]}>
          <planeGeometry args={[caida, alto - piso]} />
          <meshStandardMaterial
            map={tela ?? undefined}
            emissive="#ffffff"
            emissiveMap={tela ?? undefined}
            emissiveIntensity={0.45}
            roughness={0.95}
          />
        </mesh>
      ))}
      <mesh position={[0, alto - altoCenefa / 2, -0.2]}>
        <planeGeometry args={[medio * 2, altoCenefa]} />
        <meshStandardMaterial
          map={cenefa ?? undefined}
          emissive="#ffffff"
          emissiveMap={cenefa ?? undefined}
          emissiveIntensity={0.45}
          roughness={0.95}
        />
      </mesh>
    </group>
  );
}
