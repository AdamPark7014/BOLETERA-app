'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { conResplandor } from './materiales';
import { MITAD_LARGO, type Caja, type PlantillaArena } from './arenaPlantilla';

const _o = new THREE.Object3D();
const _c = new THREE.Color();

/** Cinta de vallas LED: un tramo de 4 m con «BLACK TICKET» en dorado sobre negro; se repite a lo largo de cada valla. */
function texturaLed(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 232;
  const g = c.getContext('2d')!;
  g.fillStyle = '#07080c';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(232,207,152,0.55)';
  g.fillRect(0, 10, c.width, 6);
  g.fillRect(0, c.height - 16, c.width, 6);
  g.fillStyle = '#e8cf98';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 96px "Inter", "Segoe UI", sans-serif';
  g.fillText('BLACK TICKET', c.width / 2, c.height / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Una valla LED de `largo` metros (el texto se repite cada 4 m). */
function Valla({
  base,
  pos,
  tam,
  cm,
}: {
  base: THREE.Texture | null;
  pos: [number, number, number];
  tam: [number, number, number];
  cm: number;
}) {
  const largo = Math.max(tam[0], tam[2]);
  const tex = useMemo(() => {
    if (!base) return null;
    const t = base.clone();
    t.repeat.set(largo / 4, 1);
    t.needsUpdate = true;
    return t;
  }, [base, largo]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return (
    <mesh position={[pos[0] * cm, pos[1] * cm, pos[2] * cm]} raycast={() => null}>
      <boxGeometry args={[tam[0] * cm, tam[1] * cm, tam[2] * cm]} />
      <meshBasicMaterial map={tex ?? undefined} color="#d9d9d9" toneMapped={false} />
    </mesh>
  );
}

function Cajas({ cajas, cm, material }: { cajas: Caja[]; cm: number; material: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    cajas.forEach((b, i) => {
      _o.position.set(b.p[0] * cm, b.p[1] * cm, b.p[2] * cm);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(b.s[0] * cm, b.s[1] * cm, b.s[2] * cm);
      _o.updateMatrix();
      m.setMatrixAt(i, _o.matrix);
      m.setColorAt(i, _c.set(b.c));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [cajas, cm]);
  useEffect(() => () => geo.dispose(), [geo]);
  if (cajas.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      key={cajas.length}
      args={[geo, material, cajas.length]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}

/**
 * Piso de una arena de partido (dibujo realista): vallas LED con «BLACK TICKET» alrededor de la cancha, mesa de jueces y bancas en un
 * lado, y un túnel de jugadores con su alfombra en cada cabecera. Cada pieza se pone solo si cabe antes de la primera grada (lo decide
 * `plantillaArena` con el piso libre que hay). Es decorado: no se puede tocar y nada de esto son lugares vendibles. Entre 8 y 10 llamadas de dibujo.
 */
export function ArenaCancha({
  w,
  d,
  plantilla,
}: {
  w: number;
  d: number;
  plantilla: PlantillaArena;
}) {
  // Una cancha mide 28 m de largo: de ahí sale la escala (unidades del mundo por metro).
  const cm = d / (MITAD_LARGO * 2);
  const ancho = w / cm;
  const led = useMemo(() => texturaLed(), []);
  const solida = useMemo(
    () =>
      conResplandor(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          roughness: 0.74,
          metalness: 0.05,
          emissive: '#0d0f16',
        }),
        { resplandor: 1.2 }
      ),
    []
  );
  const brilla = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    []
  );
  useEffect(
    () => () => {
      solida.dispose();
      brilla.dispose();
      led?.dispose();
    },
    [solida, brilla, led]
  );
  const HX = ancho / 2;
  const HZ = MITAD_LARGO;
  const huecoCabecera = plantilla.pasoTunel - 0.6;
  // Vallas de las cabeceras: enteras o, donde hay túnel, en dos tramos que dejan pasar a los jugadores.
  const cabeceras: { x: number; z: number; largo: number; k: string }[] = [];
  for (const sz of [-1, 1] as const) {
    const conTunel = sz < 0 ? plantilla.tunel.n : plantilla.tunel.p;
    if (!conTunel) {
      cabeceras.push({ x: 0, z: sz * (HZ + 0.75), largo: ancho + 2.7, k: `c${sz}` });
      continue;
    }
    const largo = HX + 1.35 - huecoCabecera;
    for (const sx of [-1, 1] as const)
      cabeceras.push({
        x: sx * (huecoCabecera + largo / 2),
        z: sz * (HZ + 0.75),
        largo,
        k: `c${sz}${sx}`,
      });
  }
  return (
    <group>
      {[-1, 1].map((sx) => (
        <Valla
          key={`l${sx}`}
          base={led}
          cm={cm}
          pos={[sx * (HX + 0.75), 0.45, 0]}
          tam={[0.12, 0.9, HZ * 2 + 1.8]}
        />
      ))}
      {cabeceras.map((c) => (
        <Valla key={c.k} base={led} cm={cm} pos={[c.x, 0.45, c.z]} tam={[c.largo, 0.9, 0.12]} />
      ))}
      <Cajas cajas={plantilla.solidas} cm={cm} material={solida} />
      <Cajas cajas={plantilla.brillo} cm={cm} material={brilla} />
    </group>
  );
}
