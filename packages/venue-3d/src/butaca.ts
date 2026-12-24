import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Butaca de auditorio y público, a escala real (METROS; la instancia se escala con `m` = unidades del mundo por metro).
 * El asiento mira a −z; el respaldo queda en +z. El origen está en el piso, al centro de la huella.
 *
 * Cada pieza lleva una oclusión horneada en el color de vértice (más oscuro abajo y contra el respaldo) y normales suaves:
 * de lejos y de cerca se lee como tela mullida, no como cajas facetadas.
 */

/** Caja con las orillas redondeadas (normales suaves). `seg` = divisiones por eje (≥ 1). */
export function cajaSuave(
  w: number,
  h: number,
  d: number,
  r: number,
  seg: [number, number, number] = [3, 3, 3]
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]);
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  const ix = Math.max(0, hx - r);
  const iy = Math.max(0, hy - r);
  const iz = Math.max(0, hz - r);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  // Las líneas de la rejilla se reparten en el núcleo y la más cercana a la orilla se pega a su borde: ahí queda la curva.
  const mapa = (c: number, hh: number, ii: number, n: number) => {
    const t = c / hh;
    if (Math.abs(t) > 0.999) return Math.sign(t) * hh;
    if (Math.abs(t) < 1e-6) return 0;
    const borde = 1 - 2.02 / n;
    if (Math.abs(t) >= borde) return Math.sign(t) * ii;
    return (Math.sign(t) * ii * Math.abs(t)) / Math.max(1e-6, borde);
  };
  for (let i = 0; i < pos.count; i++) {
    const x = mapa(pos.getX(i), hx, ix, seg[0]);
    const y = mapa(pos.getY(i), hy, iy, seg[1]);
    const z = mapa(pos.getZ(i), hz, iz, seg[2]);
    const qx = Math.max(-ix, Math.min(ix, x));
    const qy = Math.max(-iy, Math.min(iy, y));
    const qz = Math.max(-iz, Math.min(iz, z));
    let nx = x - qx;
    let ny = y - qy;
    let nz = z - qz;
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-9) {
      nx /= l;
      ny /= l;
      nz /= l;
      pos.setXYZ(i, qx + nx * r, qy + ny * r, qz + nz * r);
      nor.setXYZ(i, nx, ny, nz);
    } else {
      pos.setXYZ(i, x, y, z);
    }
  }
  g.computeBoundingSphere();
  return g;
}

function pintarAO(
  g: THREE.BufferGeometry,
  f: (x: number, y: number, z: number) => number
): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const a = f(pos.getX(i), pos.getY(i), pos.getZ(i));
    col[i * 3] = a;
    col[i * 3 + 1] = a;
    col[i * 3 + 2] = a;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const mover = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
  g.translate(x, y, z);
  return g;
};

/** Plano de las butacas: respaldo curvo inclinado, cojín, descansabrazos y pedestal. */
export interface PiezasButaca {
  /** Tapizado (cojín y respaldo): lleva el color de la zona por instancia. */
  tapiz: THREE.BufferGeometry;
  /** Estructura (brazos, montantes, pedestal): grafito fijo. */
  estructura: THREE.BufferGeometry;
}

let _alta: PiezasButaca | null = null;
let _altaPlegada: PiezasButaca | null = null;
let _media: THREE.BufferGeometry | null = null;
let _mediaFaldon: THREE.BufferGeometry | null = null;
let _baja: THREE.BufferGeometry | null = null;

export function butacaAlta(plegada = false): PiezasButaca {
  if (plegada ? _altaPlegada : _alta) return (plegada ? _altaPlegada : _alta)!;
  // Cojín: ligeramente hundido al centro.
  const cojin = cajaSuave(0.46, 0.12, 0.44, 0.045, [4, 2, 4]);
  {
    const p = cojin.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      if (p.getY(i) > 0.03)
        p.setY(i, p.getY(i) - 0.012 * Math.max(0, 1 - (x * x) / 0.04 - (z * z) / 0.05));
    }
  }
  mover(cojin, 0, 0.4, -0.05);
  pintarAO(cojin, (_x, y) => 0.42 + 0.58 * Math.min(1, Math.max(0, (y - 0.34) / 0.12)));
  // Asiento plegado (butaca de teatro sin uso): el cojín gira hacia arriba sobre su bisagra, atrás y abajo.
  if (plegada) {
    cojin.translate(0, -0.34, -0.17);
    cojin.rotateX(1.42);
    cojin.translate(0, 0.34, 0.17);
  }
  // Respaldo: placa curva (se cierra hacia el frente) inclinada hacia atrás.
  const respaldo = cajaSuave(0.5, 0.58, 0.11, 0.045, [6, 4, 2]);
  {
    const p = respaldo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setZ(i, p.getZ(i) - 0.045 * Math.min(1, (x * x) / 0.0625));
    }
    respaldo.computeVertexNormals();
  }
  respaldo.rotateX(-0.2);
  mover(respaldo, 0, 0.76, 0.2);
  pintarAO(respaldo, (_x, y) => 0.5 + 0.5 * Math.min(1, Math.max(0, (y - 0.46) / 0.4)));
  // Faldón: el respaldo baja tapizado hasta cerca del piso. Con un solo poste negro, cada fila vista por detrás parecía una dentadura.
  const faldon = cajaSuave(0.49, 0.36, 0.035, 0.012, [1, 1, 1]);
  mover(faldon, 0, 0.29, 0.165);
  pintarAO(faldon, (_x, y) => 0.6 + 0.2 * Math.min(1, Math.max(0, (y - 0.11) / 0.36)));
  const tapiz = mergeGeometries([cojin, respaldo, faldon])!;

  const partes: THREE.BufferGeometry[] = [];
  for (const lado of [-1, 1]) {
    const brazo = cajaSuave(0.055, 0.045, 0.36, 0.02, [1, 2, 3]);
    mover(brazo, lado * 0.265, 0.62, 0.0);
    pintarAO(brazo, () => 0.85);
    partes.push(brazo);
    const montante = cajaSuave(0.04, 0.3, 0.05, 0.015, [1, 2, 1]);
    mover(montante, lado * 0.265, 0.47, 0.13);
    pintarAO(montante, (_x, y) => 0.4 + 0.6 * Math.min(1, y / 0.5));
    partes.push(montante);
  }
  // Zoclo corrido bajo el faldón: la fila se apoya en una base continua, no en patas sueltas.
  const zoclo = new THREE.BoxGeometry(0.54, 0.11, 0.05);
  mover(zoclo, 0, 0.055, 0.14);
  pintarAO(zoclo, () => 0.9);
  partes.push(zoclo);
  const estructura = mergeGeometries(partes)!;
  const res = { tapiz, estructura };
  if (plegada) _altaPlegada = res;
  else _alta = res;
  return res;
}

/** Nivel medio: cojín, respaldo y faldón como cajas (≈ 60 triángulos), sin estructura aparte. */
export function butacaMedia(conFaldon = false): THREE.BufferGeometry {
  const hecha = conFaldon ? _mediaFaldon : _media;
  if (hecha) return hecha;
  const cojin = cajaSuave(0.46, 0.12, 0.44, 0.04, [1, 1, 1]);
  mover(cojin, 0, 0.4, -0.05);
  pintarAO(cojin, (_x, y) => 0.45 + 0.55 * Math.min(1, Math.max(0, (y - 0.34) / 0.12)));
  const respaldo = cajaSuave(0.5, 0.58, 0.1, 0.04, [1, 1, 1]);
  respaldo.rotateX(-0.2);
  mover(respaldo, 0, 0.76, 0.2);
  pintarAO(respaldo, (_x, y) => 0.5 + 0.5 * Math.min(1, Math.max(0, (y - 0.46) / 0.4)));
  // `conFaldon` (sala realista): faldón a todo lo ancho; el poste angosto y casi negro se leía de lejos como dientes.
  // Sin él, la silla de siempre (cancha y dibujo básico).
  const base = conFaldon
    ? new THREE.BoxGeometry(0.5, 0.4, 0.05)
    : new THREE.BoxGeometry(0.12, 0.38, 0.1);
  mover(base, 0, conFaldon ? 0.2 : 0.19, conFaldon ? 0.165 : 0.12);
  pintarAO(base, () => (conFaldon ? 0.66 : 0.22));
  const geo = mergeGeometries([cojin, respaldo, base])!;
  if (conFaldon) _mediaFaldon = geo;
  else _media = geo;
  return geo;
}

/**
 * Nivel lejano: un prisma en «L» (cojín y respaldo en una sola pieza), 10 triángulos. Sin tapas laterales (las butacas de una fila
 * se tocan, el lado queda tapado por la vecina) ni fondo. Caras planas con normales propias: de lejos se lee como asiento y respaldo.
 */
export function butacaBaja(): THREE.BufferGeometry {
  if (_baja) return _baja;
  const hx = 0.25;
  // Perfil lateral (z, y) de lejos: cojín arriba → respaldo por el frente hasta la cresta → respaldo por atrás. Tres caras (6 triángulos) en
  // lugar de cinco: de lejos el frente del cojín y el remate del respaldo (de 12 cm) no se distinguen, y las butacas lejanas son la mayor
  // parte de los triángulos de la vista general de una arena.
  const pf: Array<[number, number]> = [
    [-0.27, 0.46], // 0 frente del cojín, arriba
    [0.15, 0.47], // 1 cojín contra el respaldo
    [0.18, 1.05], // 2 cresta del respaldo
    [0.22, 0.34], // 3 atrás, abajo
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cara = (a: number, b: number, ao: number) => {
    const [z0, y0] = pf[a]!;
    const [z1, y1] = pf[b]!;
    // Normal hacia afuera del perfil (el recorrido sube por el frente y vuelve por atrás).
    let nz = -(y1 - y0);
    let ny = z1 - z0;
    const l = Math.hypot(nz, ny) || 1;
    nz /= l;
    ny /= l;
    const k = pos.length / 3;
    for (const [x, z, y] of [
      [-hx, z0, y0],
      [hx, z0, y0],
      [hx, z1, y1],
      [-hx, z1, y1],
    ] as const) {
      pos.push(x, y, z);
      nor.push(0, ny, nz);
      col.push(ao, ao, ao);
    }
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  };
  cara(0, 1, 0.95); // cojín, arriba
  cara(1, 2, 0.62); // respaldo, frente
  cara(2, 3, 0.55); // respaldo, atrás
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  _baja = g;
  return _baja;
}

// ───────────────────────── público ─────────────────────────

/**
 * Máscaras por vértice (r = ropa, g = piel, b = pelo): el sombreador las mezcla con el color de ropa de la instancia y la piel y
 * el pelo que lleva cada persona, así una sola geometría da cientos de personas distintas.
 */
function mascara(
  g: THREE.BufferGeometry,
  r: number,
  gg: number,
  b: number,
  ao?: (y: number) => number
): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const m = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = ao ? ao(pos.getY(i)) : 1;
    m[i * 3] = r * k;
    m[i * 3 + 1] = gg * k;
    m[i * 3 + 2] = b * k;
  }
  g.setAttribute('aMask', new THREE.BufferAttribute(m, 3));
  return g;
}

function quitarUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  return g;
}

function esfera(
  rx: number,
  ry: number,
  rz: number,
  w = 8,
  h = 6,
  ph = 0,
  pl = Math.PI * 2,
  th = 0,
  tl = Math.PI
) {
  const g = new THREE.SphereGeometry(1, w, h, ph, pl, th, tl);
  g.scale(rx, ry, rz);
  return g;
}

export type Postura = 'reposo' | 'aplaude' | 'telefono';

function torso(): THREE.BufferGeometry {
  // Torso sentado: cadera, pecho y hombros (un torno de pocos lados, achatado de frente a espalda).
  const perfil = [
    new THREE.Vector2(0.05, 0.0),
    new THREE.Vector2(0.17, 0.06),
    new THREE.Vector2(0.18, 0.2),
    new THREE.Vector2(0.2, 0.36),
    new THREE.Vector2(0.21, 0.46),
    new THREE.Vector2(0.1, 0.55),
    new THREE.Vector2(0.055, 0.6),
  ];
  const g = new THREE.LatheGeometry(perfil, 8);
  g.scale(1.12, 1, 0.7);
  return quitarUV(g);
}

const _posturas = new Map<string, THREE.BufferGeometry>();

/** Persona sentada, con ≈ 150 triángulos. */
export function personaAlta(postura: Postura): THREE.BufferGeometry {
  const hit = _posturas.get(postura);
  if (hit) return hit;
  const partes: THREE.BufferGeometry[] = [];
  const t = torso();
  mover(t, 0, 0.5, 0.1);
  partes.push(mascara(t, 1, 0, 0, (y) => 0.8 + 0.2 * Math.min(1, (y - 0.5) / 0.6)));
  // Piernas: muslos al frente y pantorrillas al piso (ropa más oscura).
  const muslos = quitarUV(new THREE.BoxGeometry(0.34, 0.14, 0.4));
  mover(muslos, 0, 0.5, -0.12);
  partes.push(mascara(muslos, 0.5, 0, 0));
  for (const lado of [-1, 1]) {
    const pantorrilla = quitarUV(new THREE.BoxGeometry(0.13, 0.42, 0.13));
    mover(pantorrilla, lado * 0.09, 0.22, -0.31);
    partes.push(mascara(pantorrilla, 0.45, 0, 0, (y) => 0.5 + 0.5 * Math.min(1, y / 0.4)));
  }
  // Cuello, cabeza, pelo.
  const cuello = quitarUV(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 6, 1));
  mover(cuello, 0, 1.12, 0.1);
  partes.push(mascara(cuello, 0, 1, 0));
  const cabeza = quitarUV(esfera(0.093, 0.115, 0.1, 8, 6));
  mover(cabeza, 0, 1.25, 0.1);
  partes.push(mascara(cabeza, 0, 1, 0));
  const pelo = quitarUV(esfera(0.1, 0.12, 0.108, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.62));
  mover(pelo, 0, 1.265, 0.105);
  partes.push(mascara(pelo, 0, 0, 1));
  // Brazos según la postura.
  for (const lado of [-1, 1]) {
    const arriba = postura === 'aplaude' || (postura === 'telefono' && lado > 0);
    const brazo = quitarUV(new THREE.CylinderGeometry(0.045, 0.04, arriba ? 0.34 : 0.3, 5, 1));
    if (arriba) {
      brazo.rotateZ(lado * -0.3);
      brazo.rotateX(-0.25);
      mover(brazo, lado * 0.27, 1.12, 0.0);
    } else {
      brazo.rotateX(-1.1);
      mover(brazo, lado * 0.25, 0.8, -0.02);
    }
    partes.push(mascara(brazo, 1, 0, 0));
    const mano = quitarUV(esfera(0.04, 0.04, 0.04, 5, 4));
    if (arriba) mover(mano, lado * 0.34, 1.33, -0.08);
    else mover(mano, lado * 0.25, 0.66, -0.17);
    partes.push(mascara(mano, 0, 1, 0));
  }
  const g = mergeGeometries(partes)!;
  _posturas.set(postura, g);
  return g;
}

let _lejos: THREE.BufferGeometry | null = null;
/** Persona de lejos: un busto de cuatro caras con la cabeza (≈ 16 triángulos). */
export function personaBaja(): THREE.BufferGeometry {
  if (_lejos) return _lejos;
  const cuerpo = quitarUV(new THREE.CylinderGeometry(0.15, 0.22, 0.62, 4, 1));
  cuerpo.rotateY(Math.PI / 4);
  mover(cuerpo, 0, 0.8, 0.1);
  const cabeza = quitarUV(esfera(0.1, 0.12, 0.1, 4, 3));
  mover(cabeza, 0, 1.22, 0.1);
  _lejos = mergeGeometries([mascara(cuerpo, 1, 0, 0), mascara(cabeza, 0, 1, 0)])!;
  return _lejos;
}

/** Libera la geometría compartida (para pruebas). */
export function olvidarGeometrias(): void {
  _alta = null;
  _altaPlegada = null;
  _media = null;
  _mediaFaldon = null;
  _baja = null;
  _lejos = null;
  _posturas.clear();
}
