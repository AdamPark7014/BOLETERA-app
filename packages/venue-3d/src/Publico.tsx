'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LaidOutSeat } from './bowlLayout';
import { GENTE, atlasGente, soltarCercano, tomarCercano } from './gentePintada';
import { hashId } from './materiales';

/**
 * Público de las butacas YA VENDIDAS (y el de ambiente de la portada): siluetas humanas de espaldas que siempre dan la cara a la cámara
 * (dos triángulos cada una, una sola llamada de dibujo). Las butacas libres no llevan a nadie, así que siempre se distinguen y se pueden
 * tocar (las personas no reciben toques).
 *
 * Como en una foto de concierto: ropa oscura y apagada, la sala en penumbra y la luz del escenario POR DETRÁS (vista desde la cámara),
 * que recorta el filo de cabezas y hombros. Cada persona cambia de silueta (peinado, hombros, prenda, brazos arriba o celular), estatura,
 * ancho, inclinación y colores. Lo lejano es más oscuro y se funde en el fondo (los mipmaps lo simplifican solos). En el nivel ligero no
 * se dibuja.
 */

const vertice = /* glsl */ `
  attribute vec4 aDato;
  attribute vec2 aDir;
  varying vec2 vUv;
  varying float vAlto;
  varying float vDist;
  varying float vFrente;
  varying float vEsc;
  varying float vMota;
  varying float vCerca;
  varying float vBaja;
  varying float vCU;
  varying float vLado;
  varying vec3 vAzar;
  varying float vPrimero;
  varying vec2 vUvP;
  uniform float uCercaLista;
  uniform vec2 uCeldas;
  uniform float uTiempo;
  uniform float uBorroso;
  uniform float uMetro;
  uniform float uPie;
  uniform vec3 uEsc;
  uniform vec3 uFoco;
  void main() {
    vec4 centro = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec3 fw = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
    fw = normalize(fw + vec3(1e-5, 0.0, 0.0));
    vec2 rel = centro.xz - cameraPosition.xz;
    float adelante = dot(rel, fw.xz);
    if (uBorroso > 0.5) {
      // Sentado: quien queda justo en la línea hacia el escenario se corre un poco a un lado (está en su butaca; solo se mueve el dibujo).
      vec2 rg = vec2(-fw.z, fw.x);
      float lado = dot(rel, rg);
      float banda = (0.34 + 0.16 * aDato.z) * uMetro * smoothstep(0.0, 0.8 * uMetro, adelante) * (1.0 - smoothstep(2.6 * uMetro, 5.5 * uMetro, adelante));
      if (abs(lado) < banda) {
        float cara = abs(lado) < 0.03 * uMetro ? (aDato.w > 0.5 ? 1.0 : -1.0) : sign(lado);
        centro.xz += rg * (cara * banda - lado);
      }
    }
    // Encuadre: las dos filas de enfrente se hunden un poco para que solo asome su silueta en el borde de abajo.
    if (uBorroso > 0.5) centro.y -= 0.32 * uMetro * (1.0 - smoothstep(1.2 * uMetro, 4.2 * uMetro, adelante));
    float alto = length(instanceMatrix[1].xyz);
    float ancho = length(instanceMatrix[0].xyz);
    vec3 der = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
    der = normalize(der + vec3(1e-5, 0.0, 0.0));
    float cel = aDato.x;
    // Sentado, los brazos en alto de las filas de enfrente taparían el escenario: esas personas van quietas.
    if (uBorroso > 0.5 && adelante < 6.0 * uMetro && cel > 23.5) cel = mod(cel, 24.0);
    // Una calva a un metro de la cámara ocupa la foto como un globo: de cerca va con pelo.
    if (uBorroso > 0.5 && adelante < 5.0 * uMetro && abs(cel - 6.0) < 0.5) cel = 12.0;
    float activo = step(23.5, cel) * step(cel, 27.5);
    // Cada quien un poco inclinado; respiran y los brazos en alto se mecen (sin eso la sala parece una foto pegada).
    float ang = (aDato.z - 0.5) * 0.13 + sin(uTiempo * 0.9 + aDato.y * 31.0) * 0.012 + sin(uTiempo * 2.4 + aDato.y * 47.0) * 0.05 * activo;
    ang *= 1.0 - step(0.5, uPie);
    float baja = max(0.0, -position.y);
    float afina = 1.0 - 0.3 * min(1.0, baja / 0.6);
    vec2 q = vec2(position.x * ancho * afina, (position.y - 0.25) * alto);
    q = vec2(q.x * cos(ang) - q.y * sin(ang), q.x * sin(ang) + q.y * cos(ang));
    vec3 p = centro.xyz + der * q.x + vec3(0.0, q.y + 0.25 * alto, 0.0);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float u = aDato.w > 0.5 ? 1.0 - uv.x : uv.x;
    float v = uv.y;
    if (uPie > 0.5) v = max(v, 0.02);
    float fila = floor(cel / uCeldas.x);
    vUv = vec2((cel - fila * uCeldas.x + 0.012 + u * 0.976) / uCeldas.x, (uCeldas.y - 1.0 - fila + 0.004 + v * 0.992) / uCeldas.y);
    vCU = (cel - fila * uCeldas.x + 0.5) / uCeldas.x;
    // Sentado, las filas de enfrente usan las personas horneadas (cabeza, orejas, cuello, hombros y pelo con volumen).
    vPrimero = uCercaLista > 0.5 && uBorroso > 0.5 && uPie < 0.5 && adelante < 6.0 * uMetro ? 1.0 : 0.0;
    float quien = mod(floor(aDato.y * 61.0), 8.0);
    float filaP = floor(quien / 4.0);
    vUvP = vec2((quien - filaP * 4.0 + 0.004 + u * 0.992) / 4.0, (1.0 - filaP + 0.002 + uv.y * 0.996) / 2.0);
    vAlto = v;
    vBaja = baja;
    vAzar = vec3(aDato.y, aDato.z, fract(aDato.y * 17.3 + aDato.z * 5.1));
    // Distancia del cuerpo completo (no del píxel): así nunca se recorta medio cuerpo.
    vDist = -(viewMatrix * vec4(centro.xyz, 1.0)).z;
    // Qué tan cerca de la tarima (concierto con pista o arena): 1 pegado, 0 al fondo.
    vEsc = uEsc.z > 0.0 ? 1.0 - smoothstep(0.0, uEsc.z, length(centro.xz - uEsc.xy)) : 1.0;
    // Ronda 11: manchas de luz y de gente en el fondo de la pista, para que no sea una masa pareja.
    vMota = 0.5 + 0.5 * sin(centro.x / uMetro * 0.23 + 1.3) * sin(centro.z / uMetro * 0.19 + 0.7);
    // Derrame de la luz del escenario (en cualquier sala): solo las primeras filas.
    vCerca = uFoco.z > 0.0 ? 1.0 - smoothstep(0.1, 1.0, length(centro.xz - uFoco.xy) / uFoco.z) : 0.0;
    vec2 haciaEsc = uFoco.xy - centro.xz;
    vLado = dot(haciaEsc / max(length(haciaEsc), 1e-4), der.xz);
    // Los dibujos son de espaldas: vistos desde el escenario se oscurecen a silueta para no mostrar la nuca como cara.
    vec2 haciaCam = cameraPosition.xz - centro.xz;
    vFrente = dot(aDir, haciaCam / max(length(haciaCam), 1e-4));
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmento = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform sampler2D uCerca;
  varying float vPrimero;
  varying vec2 vUvP;
  uniform vec3 uContorno;
  uniform float uSala;
  uniform float uBorroso;
  uniform float uMetro;
  uniform float uPie;
  uniform vec3 uEsc;
  varying vec2 vUv;
  varying float vAlto;
  varying float vDist;
  varying float vFrente;
  varying float vEsc;
  varying float vMota;
  varying float vCerca;
  varying float vBaja;
  varying float vCU;
  varying float vLado;
  varying vec3 vAzar;

  // Ropa de concierto (colores lineales): casi todo negro, azul marino y gris; muy poco color y nada brillante.
  vec3 colorRopa(float k) {
    if (k < 0.30) return vec3(0.010, 0.010, 0.013);
    if (k < 0.45) return vec3(0.011, 0.017, 0.036);
    if (k < 0.58) return vec3(0.028, 0.029, 0.034);
    if (k < 0.66) return vec3(0.038, 0.045, 0.072);
    if (k < 0.73) return vec3(0.062, 0.058, 0.056);
    if (k < 0.80) return vec3(0.060, 0.014, 0.022);
    if (k < 0.85) return vec3(0.018, 0.034, 0.028);
    if (k < 0.91) return vec3(0.055, 0.032, 0.020);
    if (k < 0.95) return vec3(0.115, 0.105, 0.098);
    return vec3(0.230, 0.220, 0.210);
  }
  vec3 colorPiel(float k) {
    if (k < 0.30) return vec3(0.25, 0.135, 0.088);
    if (k < 0.60) return vec3(0.18, 0.090, 0.056);
    if (k < 0.82) return vec3(0.115, 0.055, 0.034);
    return vec3(0.34, 0.215, 0.150);
  }
  vec3 colorPelo(float k) {
    if (k < 0.40) return vec3(0.007, 0.006, 0.006);
    if (k < 0.62) return vec3(0.022, 0.012, 0.008);
    if (k < 0.76) return vec3(0.052, 0.028, 0.014);
    if (k < 0.82) return vec3(0.095, 0.030, 0.014);
    if (k < 0.90) return vec3(0.190, 0.125, 0.052);
    return vec3(0.135, 0.133, 0.135);
  }

  float azarDe(vec2 p) {
    return fract(sin(dot(p, vec2(39.3468, 11.135))) * 24634.6345);
  }
  // Ruido de valor: manchas suaves e irregulares (un patrón de senos se veía como pana o gorro de baño rayado).
  float ruidoSuave(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(azarDe(i), azarDe(i + vec2(1.0, 0.0)), f.x), mix(azarDe(i + vec2(0.0, 1.0)), azarDe(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    float dM = vDist / max(uMetro, 1e-4);
    // Quien queda casi pegado a la cámara se vería como una cabeza enorme en una esquina: fuera.
    if (dM < mix(3.4, 0.95, step(0.5, uBorroso))) discard;
    // Sentado, las filas de enfrente van fuera de foco, como en una foto (mipmap más suave y borde difuso).
    float suave = uBorroso * (1.0 - smoothstep(1.4, 4.2, dM));
    float detalleCercaB = 1.0 - smoothstep(3.0, 11.0, dM);
    vec4 t;
    float cobertura;
    if (vPrimero > 0.5) {
      // Primer plano: la silueta ya trae el desenfoque horneado y lo más próximo se suaviza un poco más.
      t = texture2D(uCerca, vUvP, suave * 1.6);
      cobertura = t.a;
    } else {
      t = texture2D(uAtlas, vUv, suave * 1.1);
      // Cuerpo de quien está de pie (debajo del busto): donde la última fila del dibujo tiene huecos se toma el centro.
      if (vBaja > 0.001 && t.a < 0.5) t = texture2D(uAtlas, vec2(vCU, vUv.y));
      // De cerca el borde usa toda la rampa del píxel magnificado (sin escalones); lejos, nítido.
      float ancho = max(fwidth(t.a) * 0.7, mix(0.06, 0.3, detalleCercaB) + suave * 0.18);
      cobertura = smoothstep(0.5 - ancho, 0.5 + ancho, t.a);
    }
    if (cobertura < 0.02) discard;
    // Primer plano: borde firme (el borde semitransparente dejaba un halo rojizo de la butaca de atrás).
    if (vPrimero > 0.5) { if (cobertura < 0.45) discard; cobertura = 1.0; }
    vec3 m = t.rgb / max(t.a, 1e-3);
    // De cerca: hebras en el pelo y grano en la tela (sin eso se ven como recortes de papel).
    float detalleCerca = detalleCercaB * (1.0 - vPrimero);
    vec2 px = vUv * vec2(1536.0, 1088.0);
    // Mechones: ruido estirado hacia abajo y ondulado; grano de tela: ruido fino.
    float hebra = ruidoSuave(vec2(px.x * 0.42 + ruidoSuave(px * 0.03) * 5.0, px.y * 0.055));
    float grano = azarDe(floor(px * 0.75));
    float pantalla = smoothstep(1.3, 1.75, m.r + m.g);
    float piel = min(1.0, m.r) * (1.0 - pantalla);
    float pelo = min(1.0, m.g) * (1.0 - pantalla);
    float ropa = max(0.0, 1.0 - piel - pelo - pantalla);
    float filo = clamp((m.b - 0.45) / 0.55, 0.0, 1.0);
    // En primer plano el cuello y las orejas no deben encenderse (se veían como tubos claros).
    filo *= 1.0 - 0.6 * piel * vPrimero;
    // Magnificado de cerca el filo se volvía un contorno grueso de calcomanía: se afina.
    filo = mix(filo, filo * filo, detalleCerca * 0.85);
    float sombra = m.b < 0.40 ? clamp(m.b / 0.35, 0.3, 1.0) : 1.0;

    vec3 tinteRopa = colorRopa(vAzar.x);
    // A contraluz la nuca, las orejas y las calvas quedan en sombra (con su color pleno se veían como globos encendidos).
    vec3 base = tinteRopa * ropa * mix(1.0, 0.7 + 0.6 * grano, detalleCerca) + colorPiel(vAzar.z) * piel * mix(0.62, 0.42, vPrimero)
      // Sentado, el pelo claro o canoso a un metro salta como un gorro blanco: de cerca se apaga (está a contraluz).
      + colorPelo(fract(vAzar.y * 7.7 + 0.13) * mix(1.0, 0.8, vPrimero)) * pelo * mix(1.0, 0.45 + 1.1 * hebra, detalleCerca) * mix(1.0, 0.42, uBorroso * detalleCerca) * mix(1.0, 0.45, vPrimero);

    float lejos = smoothstep(9.0, 46.0, dM);
    float arriba = smoothstep(0.1, 0.72, vAlto);
    // Luz de sala tenue desde arriba (más en cabeza y hombros) y derrame del escenario en las primeras filas.
    float amb = (0.16 + 0.62 * uSala) * (0.42 + 0.72 * arriba) * mix(1.0, 0.68, lejos) * mix(1.0, 0.52, uBorroso);
    // Ronda 11: la luz del escenario llega más lejos que el cuadrado de la cercanía y el fondo de la pista se rompe en manchas.
    float luzEsc = pow(vEsc, 0.7);
    float penumbra = uEsc.z > 0.0 ? (uPie > 0.5 ? mix(0.4, 1.35, luzEsc * luzEsc) * mix(0.68 + 0.64 * vMota, 1.0, luzEsc) : 0.3 + 0.7 * vEsc) : 1.0;
    vec3 bano = mix(uContorno, vec3(1.0, 0.86, 0.72), 0.55);
    vec3 c = base * sombra * (amb * penumbra + bano * vCerca * vCerca * 0.55);

    // Contraluz: el escenario queda del otro lado, así que su luz recorta la coronilla, el pelo y los hombros. Tono frío o cálido según el
    // lado de la sala y un poco al azar; más fuerte cerca de la tarima.
    vec3 frio = mix(uContorno, vec3(0.55, 0.45, 1.0), 0.25);
    vec3 calido = vec3(1.0, 0.62, 0.36);
    vec3 luzFilo = mix(frio, calido, smoothstep(0.35, 0.65, vAzar.z + vLado * 0.6));
    float lateral = clamp(1.0 + vLado * (vUv.x * 8.0 - floor(vUv.x * 8.0) - 0.5) * 1.6, 0.35, 1.7);
    float fuerza = (0.115 + 0.27 * vCerca + 0.03 * uBorroso) * mix(1.0, 0.62, lejos) * (0.75 + 0.5 * vAzar.x);
    fuerza *= uEsc.z > 0.0 ? 0.35 + 0.9 * vEsc : 1.0;
    float materialFilo = 1.0 + 0.55 * pelo + 0.25 * piel - 0.15 * ropa;
    c += luzFilo * (filo * filo * 0.7 + filo * 0.3) * fuerza * lateral * materialFilo * smoothstep(0.08, 0.3, vAlto);
    // De cerca, algunos mechones atrapan el contraluz (es lo que hace que se lea como pelo y no como tela).
    c += luzFilo * pelo * detalleCerca * smoothstep(0.52, 0.86, hebra) * (0.012 + 0.05 * filo) * (0.5 + vCerca);
    // El pelo y la piel reciben además un poco de la luz que rebota en la sala.
    c += base * filo * 0.6;

    // Pantalla del celular: lo que están grabando.
    vec3 video = mix(vec3(0.16, 0.24, 0.55), vec3(0.62, 0.56, 0.70), smoothstep(0.2, 0.8, fract(vUv.y * 37.0 + vAzar.y)));
    c = mix(c, video * (0.75 + 0.5 * vAzar.z), pantalla);

    // De pie: la prenda baja hasta la cintura y de ahí al piso, pantalón oscuro.
    float cintura = smoothstep(0.3, 0.7, vBaja);
    c = mix(c, vec3(0.006, 0.008, 0.016) * (0.6 + uSala) * penumbra, cintura);
    // Aire de sala: lo lejano se funde en la penumbra azulada.
    c = mix(c, vec3(0.006, 0.008, 0.020), lejos * 0.22);
    // Desde el lado del escenario se ven de frente: silueta.
    c *= mix(1.0, 0.45, smoothstep(0.05, 0.45, vFrente));
    // Primer plano: silueta oscura sin contorno claro (de cerca, cualquier detalle se leía como muñeco).
    c = mix(c, c * 0.28, vPrimero);
    gl_FragColor = vec4(c, cobertura);
    #include <colorspace_fragment>
  }
`;

/** De pie: el busto empieza a 1.1 m del piso y el cuerpo baja de ahí hasta el piso (EXT_PIE sobra y queda bajo el piso). */
const BASE_PIE = 1.12;
const EXT_PIE = 1.3;
const _o = new THREE.Object3D();

/** Azar estable 0..1 a partir del hash de la butaca. */
const parte = (h: number, n: number) =>
  (Math.imul(h ^ (n * 0x9e3779b9), 2654435761) >>> 8) / 16777216;

export function Publico({
  butacas,
  m,
  contorno = '#4dadff',
  sala = 0.6,
  borroso = false,
  animar = true,
  pie = false,
  escenario = null,
  foco = null,
}: {
  /** De pie (pista de un concierto): el recorte lleva el cuerpo hasta el piso y las «butacas» son puntos del piso (`py` = piso). */
  pie?: boolean;
  /** Concierto: dónde está la tarima (mundo) y hasta dónde llega su luz; la gente más lejos (de pie en la pista o sentada en las gradas) queda en penumbra. */
  escenario?: { x: number; z: number; r: number } | null;
  /** Dónde está el escenario (mundo) y hasta dónde derrama su luz: de ahí sale el contraluz. Sin él, se usa `escenario`. */
  foco?: { x: number; z: number; r: number } | null;
  /** Las butacas vendidas (solo esas llevan a alguien). */
  butacas: LaidOutSeat[];
  /** Unidades del mundo por metro. */
  m: number;
  /** Color de la luz que viene del escenario. */
  contorno?: string;
  /** Qué tan prendida está la luz de la sala (0–1). */
  sala?: number;
  /** Sentado en una butaca: las personas de enfrente van un poco fuera de foco y se apartan de la línea al escenario. */
  borroso?: boolean;
  animar?: boolean;
}) {
  const malla = useRef<THREE.InstancedMesh>(null);
  const n = butacas.length;
  const luz = foco ?? escenario;
  // La cámara del visor mira hacia el escenario: dibujar primero a quien está más cerca de la tarima es dibujar de lejos a cerca, y los
  // bordes suaves se mezclan bien sin reordenar cada cuadro. Sin escenario (cancha) queda el orden de llegada.
  const lx = luz?.x;
  const lz = luz?.z;
  const orden = useMemo(() => {
    if (lx === undefined || lz === undefined) return butacas;
    const d = (s: LaidOutSeat) => (s.px - lx) ** 2 + (s.pz - lz) ** 2;
    return [...butacas].sort((a, b) => d(a) - d(b));
  }, [butacas, lx, lz]);

  const geo = useMemo(() => {
    let g: THREE.BufferGeometry;
    if (pie) {
      // Tira de tres filas: el cuerpo (de y = −EXT a 0, con el color de la última fila del dibujo) y el busto (de 0 a 1).
      g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [-0.5, -EXT_PIE, 0, 0.5, -EXT_PIE, 0, -0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0],
          3
        )
      );
      g.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1], 2)
      );
      g.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
    } else {
      g = new THREE.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
    }
    const datos = new Float32Array(Math.max(1, n) * 4);
    const dir = new Float32Array(Math.max(1, n) * 2);
    // Parte con brazos arriba o celular: pocos sentados; en la pista de pie, más.
    const pBrazos = pie ? 0.1 : 0.035;
    const pCel = pie ? 0.12 : 0.055;
    orden.forEach((s, i) => {
      const h = hashId(s.id) >>> 0;
      const g0 = parte(h, 1);
      const cual = h % 4;
      datos[i * 4] =
        g0 < pBrazos
          ? GENTE.normales + cual
          : g0 < pBrazos + pCel
            ? GENTE.normales + GENTE.brazos + cual
            : (h >>> 4) % GENTE.normales;
      datos[i * 4 + 1] = parte(h, 2);
      datos[i * 4 + 2] = parte(h, 3);
      datos[i * 4 + 3] = (h >>> 15) & 1;
      dir[i * 2] = -Math.sin(s.rotY);
      dir[i * 2 + 1] = -Math.cos(s.rotY);
    });
    g.setAttribute('aDato', new THREE.InstancedBufferAttribute(datos, 4));
    g.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 2));
    return g;
  }, [orden, n, pie]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertice,
        fragmentShader: fragmento,
        // Bordes suaves: las instancias van ordenadas de la tarima hacia atrás (ver `orden`), que es de lejos a cerca de la cámara.
        transparent: true,
        uniforms: {
          uAtlas: { value: atlasGente() },
          uCerca: { value: null },
          uCercaLista: { value: 0 },
          uCeldas: { value: new THREE.Vector2(GENTE.columnas, GENTE.filas) },
          uTiempo: { value: 0 },
          uContorno: { value: new THREE.Color(contorno) },
          uSala: { value: sala },
          uBorroso: { value: borroso ? 1 : 0 },
          uMetro: { value: m },
          uPie: { value: pie ? 1 : 0 },
          uEsc: { value: new THREE.Vector3() },
          uFoco: { value: new THREE.Vector3() },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  useLayoutEffect(() => {
    material.uniforms.uContorno!.value.set(contorno);
    material.uniforms.uSala!.value = sala;
    material.uniforms.uBorroso!.value = borroso ? 1 : 0;
    material.uniforms.uAtlas!.value = atlasGente();
    material.uniforms.uMetro!.value = m;
    material.uniforms.uPie!.value = pie ? 1 : 0;
    material.uniforms.uEsc!.value.set(escenario?.x ?? 0, escenario?.z ?? 0, escenario?.r ?? 0);
    material.uniforms.uFoco!.value.set(luz?.x ?? 0, luz?.z ?? 0, luz?.r ?? 0);
  }, [material, contorno, sala, borroso, m, pie, escenario, luz]);
  // El atlas de primer plano (~6 MB entre imagen y textura) solo vive mientras hay una vista desde un asiento: al salir se suelta.
  useLayoutEffect(() => {
    if (!borroso) return;
    material.uniforms.uCerca!.value = tomarCercano();
    return () => {
      material.uniforms.uCerca!.value = null;
      soltarCercano();
    };
  }, [material, borroso]);
  useEffect(
    () => () => {
      material.dispose();
      geo.dispose();
    },
    [material, geo]
  );

  useLayoutEffect(() => {
    const mesh = malla.current;
    if (!mesh) return;
    mesh.count = n;
    orden.forEach((s, i) => {
      const h = hashId(s.id) >>> 0;
      // Estaturas y anchos distintos: de 0.92 a 1.08 de alto y de 0.9 a 1.12 de ancho.
      const k = 0.92 + parte(h, 4) * 0.16;
      const w = 0.9 + parte(h, 5) * 0.22;
      // Un poco al frente del respaldo (de ahí para abajo la tapa su butaca) y nunca exactamente al centro de la butaca.
      const lado = (parte(h, 6) - 0.5) * 0.08 * m;
      const fx = pie ? 0 : -Math.sin(s.rotY) * 0.05 * m + Math.cos(s.rotY) * lado;
      const fz = pie ? 0 : -Math.cos(s.rotY) * 0.05 * m - Math.sin(s.rotY) * lado;
      _o.position.set(s.px + fx, s.py + (pie ? BASE_PIE : GENTE.base) * m, s.pz + fz);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(GENTE.ancho * w * m, GENTE.alto * k * m, 1);
      _o.updateMatrix();
      mesh.setMatrixAt(i, _o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [orden, n, m, geo, pie]);

  useFrame(({ clock }) => {
    if (animar) material.uniforms.uTiempo!.value = clock.elapsedTime;
    const cerca = material.uniforms.uCerca!.value as THREE.DataTexture | null;
    material.uniforms.uCercaLista!.value = cerca?.userData.listo ? 1 : 0;
  });

  if (n === 0) return null;
  return (
    <instancedMesh
      renderOrder={6}
      key={n}
      ref={malla}
      args={[geo, material, n]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}
