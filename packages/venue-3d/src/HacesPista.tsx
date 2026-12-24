'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const vertex = /* glsl */ `
  attribute float aT;
  attribute vec3 aCol;
  varying float vT;
  varying vec3 vCol;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    vT = aT;
    vCol = aCol;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const fragment = /* glsl */ `
  uniform float uOpacity;
  varying float vT;
  varying vec3 vCol;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    // Bordes suaves (el haz se ve de frente en el centro y se pierde en la orilla) y más vivo cerca del foco.
    float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.4);
    float a = uOpacity * (0.18 + 0.82 * pow(clamp(vT, 0.0, 1.0), 1.3)) * edge;
    gl_FragColor = vec4(vCol * a, a);
  }
`;

const COLORES = ['#6ea8ff', '#ffe2b8', '#8f7dff', '#ffe2b8', '#6ea8ff', '#ffd0a0', '#7fc2ff'];

/**
 * Haces suaves de las luces de la armadura sobre las primeras filas de la pista de un concierto (dibujo realista): siete conos abiertos,
 * azul del escenario y blanco cálido, que bajan hasta las cabezas. Una sola llamada de dibujo y nada que tocar.
 * `origen` es el centro del frente del escenario (mundo) a la altura de la armadura; `haciaPista` el sentido (unitario, horizontal) en que está
 * la gente; `ancho` lo ancho del escenario y `metro` las unidades del mundo por metro.
 */
export function HacesPista({
  origen,
  haciaPista,
  ancho,
  metro,
}: {
  origen: { x: number; y: number; z: number };
  haciaPista: { x: number; z: number };
  ancho: number;
  metro: number;
}) {
  const geo = useMemo(() => {
    const partes: THREE.BufferGeometry[] = [];
    const abajo = new THREE.Vector3(0, -1, 0);
    const lat = { x: -haciaPista.z, z: haciaPista.x };
    COLORES.forEach((hex, i) => {
      const u = (i - 3) / 3; // −1 … 1 a lo ancho del escenario
      const o = new THREE.Vector3(
        origen.x + lat.x * u * ancho * 0.42 + haciaPista.x * metro * 1.5,
        origen.y,
        origen.z + lat.z * u * ancho * 0.42 + haciaPista.z * metro * 1.5
      );
      // Cada haz cae a una distancia distinta (de 9 a 24 m) y abre un poco hacia afuera.
      const dist = (9 + ((i * 7) % 5) * 3.6) * metro;
      const fin = new THREE.Vector3(
        origen.x + lat.x * u * ancho * 0.6 + haciaPista.x * dist,
        1.3 * metro,
        origen.z + lat.z * u * ancho * 0.6 + haciaPista.z * dist
      );
      const dir = fin.clone().sub(o);
      const largo = dir.length() * 1.04;
      dir.normalize();
      const g = new THREE.ConeGeometry(3.4 * metro * (0.85 + 0.12 * (i % 3)), largo, 28, 1, true);
      g.rotateX(Math.PI);
      g.translate(0, -largo / 2, 0);
      const pos = g.getAttribute('position');
      const t = new Float32Array(pos.count);
      const col = new Float32Array(pos.count * 3);
      const c = new THREE.Color(hex);
      for (let k = 0; k < pos.count; k++) {
        t[k] = 1 + pos.getY(k) / largo;
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
      g.setAttribute('aT', new THREE.BufferAttribute(t, 1));
      g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          o,
          new THREE.Quaternion().setFromUnitVectors(abajo, dir),
          new THREE.Vector3(1, 1, 1)
        )
      );
      partes.push(g);
    });
    const m = mergeGeometries(partes)!;
    partes.forEach((g) => g.dispose());
    return m;
  }, [origen.x, origen.y, origen.z, haciaPista.x, haciaPista.z, ancho, metro]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.46 } },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    []
  );
  useEffect(
    () => () => {
      geo.dispose();
      material.dispose();
    },
    [geo, material]
  );
  return <mesh geometry={geo} material={material} frustumCulled={false} raycast={() => null} />;
}
