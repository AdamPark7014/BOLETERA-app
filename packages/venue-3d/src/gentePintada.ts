import * as THREE from 'three';
// El atlas de primer plano pesa ~250 KB: se pide aparte, solo cuando se abre la vista desde un asiento.
const CERCANOS = { columnas: 4, filas: 2, total: 8, celdaW: 384, celdaH: 544 } as const;

/**
 * Público del dibujo realista: siluetas humanas vistas de espaldas, pintadas en un lienzo al arrancar (nada que descargar).
 *
 * Cada píxel guarda MÁSCARAS, no colores: R = piel, G = pelo (R y G a la vez = pantalla de un celular), B = detalle de la ropa y del
 * pelo (≤ 0.35) o filo de contraluz (≥ 0.45), A = cobertura. El color de ropa, piel y pelo lo pone el sombreador por persona, así
 * 32 siluetas dan cientos de personas distintas. Los valores van premultiplicados por A para que los mipmaps no ensucien los bordes.
 */
export const GENTE = {
  columnas: 8,
  filas: 4,
  total: 32,
  celdaW: 192,
  celdaH: 272,
  /** Tamaño real de la celda (metros). */
  ancho: 0.72,
  alto: 1.02,
  /** Altura (m, sobre el piso de la butaca) del borde de abajo de la celda: del cojín al hombro queda detrás del respaldo. */
  base: 0.74,
  /** Celdas 0..23 sentados tranquilos, 24..27 con brazos arriba, 28..31 con el celular en alto. */
  normales: 24,
  brazos: 4,
  celulares: 4,
} as const;

type Material = 'ropa' | 'piel' | 'pelo' | 'pantalla';
type Trazo = (g: CanvasRenderingContext2D) => void;

interface Capas {
  cubre: CanvasRenderingContext2D;
  piel: CanvasRenderingContext2D;
  pelo: CanvasRenderingContext2D;
  detalle: CanvasRenderingContext2D;
}

const PX_M = GENTE.celdaW / GENTE.ancho;

function lienzo(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true })!;
}

/** Azar repetible (mismas personas en cada arranque). */
function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0;
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
  };
}

// ── Formas (en metros; x = 0 al centro, y = 0 en el borde de abajo de la celda, y hacia arriba) ──

const elipse =
  (x: number, y: number, rx: number, ry: number, giro = 0): Trazo =>
  (g) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, giro, 0, Math.PI * 2);
    g.fill();
  };

const poligono =
  (pts: [number, number][]): Trazo =>
  (g) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };

const linea =
  (pts: [number, number][], grosor: number): Trazo =>
  (g) => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = grosor;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };

/** Espalda sentada: de la cadera a los hombros, con el trapecio cayendo hacia el cuello. */
const espalda =
  (hombros: number, cintura: number, altoH: number, caida: number): Trazo =>
  (g) => {
    const h = hombros / 2;
    const c = cintura / 2;
    g.beginPath();
    g.moveTo(-c, -0.05);
    g.bezierCurveTo(-c - 0.01, 0.08, -h - 0.012, 0.16, -h, altoH - 0.06);
    g.bezierCurveTo(
      -h + 0.004,
      altoH + 0.008,
      -h + 0.04,
      altoH + 0.035 - caida,
      -h + 0.095,
      altoH + 0.048 - caida * 0.6
    );
    g.bezierCurveTo(-0.11, altoH + 0.063, -0.07, altoH + 0.072, -0.058, altoH + 0.105);
    g.lineTo(0.058, altoH + 0.105);
    g.bezierCurveTo(
      0.07,
      altoH + 0.072,
      0.11,
      altoH + 0.063,
      h - 0.095,
      altoH + 0.048 - caida * 0.6
    );
    g.bezierCurveTo(h - 0.04, altoH + 0.035 - caida, h - 0.004, altoH + 0.008, h, altoH - 0.06);
    g.bezierCurveTo(h + 0.012, 0.16, c + 0.01, 0.08, c, -0.05);
    g.closePath();
    g.fill();
  };

function pintar(c: Capas, mat: Material, trazo: Trazo) {
  const capas: [CanvasRenderingContext2D, boolean][] = [
    [c.cubre, true],
    [c.piel, mat === 'piel' || mat === 'pantalla'],
    [c.pelo, mat === 'pelo' || mat === 'pantalla'],
    [c.detalle, false],
  ];
  for (const [g, suma] of capas) {
    g.globalCompositeOperation = suma ? 'source-over' : 'destination-out';
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    trazo(g);
  }
}

/** Pliegue o costura oscura (no cambia la silueta). */
function detalle(c: Capas, trazo: Trazo, fuerza = 0.6) {
  const g = c.detalle;
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = fuerza;
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  trazo(g);
  g.globalAlpha = 1;
}

// ── Personas ──

type Peinado =
  | 'corto'
  | 'rapado'
  | 'medio'
  | 'largo'
  | 'ondulado'
  | 'cola'
  | 'chongo'
  | 'rizado'
  | 'calvo'
  | 'gorra'
  | 'bob';
type Prenda = 'playera' | 'camisa' | 'sudadera' | 'saco' | 'tirantes' | 'vestido';
type Gesto =
  | 'quieto'
  | 'brazo'
  | 'brazos'
  | 'aplauso'
  | 'puno'
  | 'celDer'
  | 'celIzq'
  | 'celDos'
  | 'celAlto';

interface Persona {
  pelo: Peinado;
  prenda: Prenda;
  hombros: number;
  gesto: Gesto;
  /** Cabeza ligeramente a un lado y girada (se asoma una oreja). */
  cx: number;
  giro: number;
}

function brazo(
  c: Capas,
  p: Persona,
  hombro: [number, number],
  codo: [number, number],
  mano: [number, number],
  dedos = true
) {
  const desnudo = p.prenda === 'tirantes' || p.prenda === 'vestido';
  const manga = p.prenda === 'playera';
  pintar(c, desnudo ? 'piel' : 'ropa', linea([hombro, codo], 0.078));
  pintar(
    c,
    desnudo || manga ? 'piel' : 'ropa',
    linea([codo, mano], desnudo || manga ? 0.052 : 0.064)
  );
  const dx = mano[0] - codo[0];
  const dy = mano[1] - codo[1];
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  pintar(
    c,
    'piel',
    elipse(
      mano[0] + ux * 0.025,
      mano[1] + uy * 0.025,
      0.027,
      0.042,
      Math.atan2(uy, ux) - Math.PI / 2
    )
  );
  if (dedos)
    for (const k of [-0.018, -0.004, 0.012])
      pintar(
        c,
        'piel',
        linea(
          [
            [mano[0] + ux * 0.045 - uy * k, mano[1] + uy * 0.045 + ux * k],
            [mano[0] + ux * 0.085 - uy * k * 1.6, mano[1] + uy * 0.085 + ux * k * 1.6],
          ],
          0.012
        )
      );
}

function celular(c: Capas, x: number, y: number, giro: number, horizontal = false) {
  const w = horizontal ? 0.15 : 0.078;
  const h = horizontal ? 0.078 : 0.15;
  const rect =
    (rw: number, rh: number): Trazo =>
    (g) => {
      g.save();
      g.translate(x, y);
      g.rotate(giro);
      g.beginPath();
      if (typeof g.roundRect === 'function') g.roundRect(-rw / 2, -rh / 2, rw, rh, 0.012);
      else g.rect(-rw / 2, -rh / 2, rw, rh);
      g.fill();
      g.restore();
    };
  pintar(c, 'ropa', rect(w, h));
  pintar(c, 'pantalla', rect(w - 0.012, h - 0.014));
}

function persona(c: Capas, p: Persona, r: () => number) {
  const altoH = 0.285 + (r() - 0.5) * 0.02;
  const cintura = Math.min(p.hombros - 0.08, 0.34 + (r() - 0.5) * 0.05);
  const caida = p.hombros < 0.42 ? 0.05 : 0.01;
  const cx = p.cx;
  const cy = altoH + 0.208;
  const rx = 0.079 + (r() - 0.5) * 0.008;
  const ry = 0.103 + (r() - 0.5) * 0.008;

  // Brazos que suben desde atrás del torso.
  const hx = p.hombros / 2 - 0.05;
  if (p.gesto === 'brazo')
    brazo(c, p, [hx, altoH - 0.03], [hx + 0.09, altoH + 0.19], [hx + 0.045, altoH + 0.46]);
  if (p.gesto === 'brazos') {
    brazo(c, p, [hx, altoH - 0.03], [hx + 0.085, altoH + 0.21], [hx + 0.02, altoH + 0.47]);
    brazo(c, p, [-hx, altoH - 0.03], [-hx - 0.085, altoH + 0.17], [-hx - 0.075, altoH + 0.43]);
  }
  if (p.gesto === 'aplauso') {
    brazo(c, p, [hx, altoH - 0.03], [hx + 0.085, altoH + 0.06], [0.1, altoH + 0.25], false);
    brazo(c, p, [-hx, altoH - 0.03], [-hx - 0.075, altoH + 0.08], [-0.095, altoH + 0.27], false);
  }
  if (p.gesto === 'puno')
    brazo(c, p, [-hx, altoH - 0.03], [-hx - 0.1, altoH + 0.2], [-hx - 0.05, altoH + 0.42], false);
  if (p.gesto === 'celDer')
    brazo(c, p, [hx, altoH - 0.04], [hx + 0.085, altoH + 0.12], [hx + 0.01, altoH + 0.33], false);
  if (p.gesto === 'celIzq')
    brazo(c, p, [-hx, altoH - 0.04], [-hx - 0.09, altoH + 0.1], [-hx - 0.025, altoH + 0.28], false);
  if (p.gesto === 'celDos') {
    brazo(c, p, [hx, altoH - 0.04], [hx + 0.035, altoH + 0.13], [0.085, altoH + 0.33], false);
    brazo(c, p, [-hx, altoH - 0.04], [-hx - 0.02, altoH + 0.16], [-0.085, altoH + 0.34], false);
  }
  if (p.gesto === 'celAlto')
    brazo(c, p, [hx, altoH - 0.03], [hx + 0.11, altoH + 0.2], [hx + 0.03, altoH + 0.45], false);

  // Torso.
  if (p.prenda === 'tirantes' || p.prenda === 'vestido') {
    pintar(c, 'piel', espalda(p.hombros - 0.015, cintura, altoH, caida + 0.02));
    const e = (p.hombros - 0.11) / 2;
    pintar(
      c,
      'ropa',
      poligono([
        [-cintura / 2, -0.05],
        [-e - 0.02, altoH - 0.13],
        [-e, altoH - 0.09],
        [-0.02, altoH - 0.12],
        [0.02, altoH - 0.12],
        [e, altoH - 0.09],
        [e + 0.02, altoH - 0.13],
        [cintura / 2, -0.05],
      ])
    );
    if (p.prenda === 'vestido') {
      pintar(
        c,
        'ropa',
        linea(
          [
            [-e + 0.01, altoH - 0.1],
            [-0.06, altoH + 0.03],
          ],
          0.018
        )
      );
      pintar(
        c,
        'ropa',
        linea(
          [
            [e - 0.01, altoH - 0.1],
            [0.06, altoH + 0.03],
          ],
          0.018
        )
      );
    }
    detalle(
      c,
      linea(
        [
          [0, altoH - 0.02],
          [0, altoH - 0.11],
        ],
        0.01
      ),
      0.35
    );
  } else {
    pintar(c, 'ropa', espalda(p.hombros, cintura, altoH, caida));
  }

  // Cuello.
  const cuello = (p.hombros > 0.45 ? 0.106 : 0.09) / 2;
  pintar(
    c,
    'piel',
    poligono([
      [cx * 0.3 - cuello - 0.006, altoH + 0.06],
      [cx - cuello, cy - 0.045],
      [cx + cuello, cy - 0.045],
      [cx * 0.3 + cuello + 0.006, altoH + 0.06],
    ])
  );

  // Detalles de la prenda.
  if (p.prenda === 'camisa') {
    pintar(
      c,
      'ropa',
      poligono([
        [-0.072, altoH + 0.103],
        [0.072, altoH + 0.103],
        [0.062, altoH + 0.062],
        [-0.062, altoH + 0.062],
      ])
    );
    detalle(
      c,
      linea(
        [
          [-0.08, altoH + 0.06],
          [0, altoH + 0.045],
          [0.08, altoH + 0.06],
        ],
        0.012
      )
    );
    detalle(
      c,
      linea(
        [
          [-p.hombros * 0.36, altoH - 0.03],
          [-0.03, altoH - 0.06],
          [p.hombros * 0.36, altoH - 0.03],
        ],
        0.008
      ),
      0.4
    );
  } else if (p.prenda === 'saco') {
    pintar(
      c,
      'ropa',
      poligono([
        [-0.08, altoH + 0.098],
        [0.08, altoH + 0.098],
        [0.07, altoH + 0.048],
        [-0.07, altoH + 0.048],
      ])
    );
    detalle(
      c,
      linea(
        [
          [-0.09, altoH + 0.045],
          [0, altoH + 0.028],
          [0.09, altoH + 0.045],
        ],
        0.012
      )
    );
    detalle(
      c,
      linea(
        [
          [0, altoH - 0.01],
          [0.004, -0.03],
        ],
        0.009
      ),
      0.55
    );
    for (const s of [-1, 1])
      detalle(
        c,
        linea(
          [
            [s * (p.hombros / 2 - 0.07), altoH - 0.04],
            [s * (cintura / 2 - 0.01), 0.04],
          ],
          0.01
        ),
        0.45
      );
  } else if (p.prenda === 'sudadera') {
    pintar(c, 'ropa', elipse(cx * 0.4, altoH + 0.04, 0.115, 0.074));
    detalle(
      c,
      (g) => {
        g.lineWidth = 0.014;
        g.beginPath();
        g.ellipse(cx * 0.4, altoH + 0.042, 0.107, 0.068, 0, Math.PI, Math.PI * 2);
        g.stroke();
      },
      0.7
    );
  } else if (p.prenda === 'playera') {
    pintar(
      c,
      'ropa',
      poligono([
        [-0.078, altoH + 0.1],
        [-0.04, altoH + 0.086],
        [0, altoH + 0.082],
        [0.04, altoH + 0.086],
        [0.078, altoH + 0.1],
        [0.07, altoH + 0.05],
        [-0.07, altoH + 0.05],
      ])
    );
    detalle(
      c,
      linea(
        [
          [-0.062, altoH + 0.085],
          [0, altoH + 0.072],
          [0.062, altoH + 0.085],
        ],
        0.01
      ),
      0.55
    );
  }
  // Pliegues bajo los brazos.
  for (const s of [-1, 1])
    detalle(
      c,
      linea(
        [
          [s * (p.hombros / 2 - 0.035), altoH - 0.09],
          [s * (p.hombros / 2 - 0.085), altoH - 0.17],
        ],
        0.014
      ),
      0.4
    );

  cabeza(c, p, r, cx, cy, rx, ry, altoH);
  // Volumen a contraluz: el centro de la cabeza y la nuca, en sombra.
  const volumen = c.detalle.createRadialGradient(cx, cy - 0.015, 0.01, cx, cy - 0.015, ry * 1.15);
  volumen.addColorStop(0, 'rgba(255,255,255,0.55)');
  volumen.addColorStop(1, 'rgba(255,255,255,0)');
  c.detalle.globalCompositeOperation = 'source-over';
  c.detalle.fillStyle = volumen;
  c.detalle.beginPath();
  c.detalle.ellipse(cx, cy - 0.015, rx * 1.3, ry * 1.25, 0, 0, Math.PI * 2);
  c.detalle.fill();
  detalle(c, elipse(cx, altoH + 0.095, 0.05, 0.022), 0.5);

  if (p.gesto === 'celDer') celular(c, hx + 0.005, altoH + 0.41, -0.08);
  if (p.gesto === 'celIzq') celular(c, -hx - 0.04, altoH + 0.34, 0.12);
  if (p.gesto === 'celDos') celular(c, 0.004, altoH + 0.39, 0.04, true);
  if (p.gesto === 'celAlto') celular(c, hx + 0.02, altoH + 0.54, -0.18);
}

function cabeza(
  c: Capas,
  p: Persona,
  r: () => number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  altoH: number
) {
  const oreja = (s: number, k = 1) =>
    pintar(
      c,
      'piel',
      elipse(cx + s * (rx - 0.001) - p.giro * 0.008, cy - 0.012, 0.011 * k, 0.023 * k)
    );
  // Nuca y cráneo.
  pintar(c, 'piel', elipse(cx, cy, rx * 0.96, ry));
  const largoPelo = p.pelo === 'largo' || p.pelo === 'ondulado';
  if (!largoPelo && p.pelo !== 'bob') {
    oreja(-1, p.giro < 0 ? 1.1 : 0.85);
    oreja(1, p.giro > 0 ? 1.1 : 0.85);
  }
  const casco = (kx: number, ky: number, bajo: number) =>
    pintar(c, 'pelo', (g) => {
      // Casco de pelo: la cabeza de arriba hasta la línea de la nuca.
      g.beginPath();
      g.ellipse(cx, cy + 0.006, rx * kx, ry * ky, 0, -0.18 * Math.PI, 1.18 * Math.PI);
      g.quadraticCurveTo(cx - rx * 0.6, cy - ry * bajo, cx, cy - ry * bajo * 0.82);
      g.quadraticCurveTo(
        cx + rx * 0.6,
        cy - ry * bajo,
        cx + rx * kx * Math.cos(-0.18 * Math.PI),
        cy + 0.006 + ry * ky * Math.sin(-0.18 * Math.PI)
      );
      g.fill();
    });
  switch (p.pelo) {
    case 'calvo':
      detalle(
        c,
        linea(
          [
            [cx - 0.05, cy - ry * 0.55],
            [cx, cy - ry * 0.62],
            [cx + 0.05, cy - ry * 0.55],
          ],
          0.008
        ),
        0.25
      );
      break;
    case 'rapado':
      casco(0.99, 1.0, 0.42);
      break;
    case 'corto':
      casco(1.06, 1.08, 0.62);
      pintar(c, 'pelo', elipse(cx + p.giro * 0.02, cy + ry * 0.55, rx * 0.95, ry * 0.55));
      break;
    case 'medio':
      casco(1.2, 1.12, 0.92);
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.05 + (i / 8) * 0.9);
        pintar(
          c,
          'pelo',
          elipse(
            cx + Math.cos(a) * rx * 1.02,
            cy + Math.sin(a) * ry * 0.98,
            0.022 + r() * 0.012,
            0.02 + r() * 0.012
          )
        );
      }
      break;
    case 'largo':
    case 'ondulado': {
      const ancho = 0.11 + r() * 0.02;
      const fin = altoH - 0.07 - r() * 0.07;
      casco(1.1, 1.08, 0.9);
      pintar(c, 'pelo', (g) => {
        g.beginPath();
        g.moveTo(cx - rx * 1.04, cy + 0.012);
        g.bezierCurveTo(
          cx - rx * 1.22,
          cy - 0.05,
          cx - rx * 0.92,
          cy - 0.085,
          cx - rx * 0.98,
          cy - 0.12
        );
        g.quadraticCurveTo(cx - rx * 1.06, altoH + 0.04, cx - ancho, altoH - 0.0);
        g.bezierCurveTo(
          cx - ancho * 1.14,
          altoH - 0.05,
          cx - ancho * 0.95,
          fin + 0.02,
          cx - ancho * 0.75,
          fin + 0.02
        );
        g.quadraticCurveTo(cx - ancho * 0.55, fin - 0.02, cx - ancho * 0.3, fin + 0.012);
        g.quadraticCurveTo(cx - ancho * 0.1, fin - 0.035, cx + ancho * 0.14, fin + 0.004);
        g.quadraticCurveTo(cx + ancho * 0.45, fin - 0.026, cx + ancho * 0.62, fin + 0.016);
        g.bezierCurveTo(
          cx + ancho * 0.96,
          fin + 0.03,
          cx + ancho * 1.16,
          altoH - 0.04,
          cx + ancho * 0.94,
          altoH + 0.01
        );
        g.quadraticCurveTo(cx + rx * 1.06, altoH + 0.04, cx + rx * 0.98, cy - 0.12);
        g.bezierCurveTo(
          cx + rx * 0.92,
          cy - 0.085,
          cx + rx * 1.22,
          cy - 0.05,
          cx + rx * 1.04,
          cy + 0.012
        );
        g.fill();
      });
      // Mechones sueltos en las puntas y los lados.
      for (let i = 0; i < 12; i++) {
        const s = i % 2 ? 1 : -1;
        const y = fin + 0.02 + r() * (altoH + 0.05 - fin);
        pintar(
          c,
          'pelo',
          linea(
            [
              [cx + s * ancho * 0.8, y + 0.035],
              [cx + s * (ancho * (0.95 + r() * 0.22)), y - 0.02],
            ],
            0.009 + r() * 0.008
          )
        );
      }
      if (p.pelo === 'ondulado')
        for (let i = 0; i < 14; i++) {
          const t = i / 13;
          const s = i % 2 ? 1 : -1;
          const y = cy - 0.02 - t * (cy - 0.02 - fin);
          pintar(
            c,
            'pelo',
            elipse(cx + s * (rx + 0.012 + t * (ancho - rx) * 0.9), y, 0.024, 0.022)
          );
        }
      for (let i = 0; i < 5; i++) {
        const x = cx + (i - 2) * 0.035;
        detalle(
          c,
          linea(
            [
              [x * 0.4 + cx * 0.6, cy + ry * 0.55],
              [x, cy - 0.03],
              [x * 1.15 - cx * 0.15, fin + 0.04],
            ],
            0.006
          ),
          0.45
        );
      }
      detalle(
        c,
        linea(
          [
            [cx + p.giro * 0.02, cy + ry * 1.08],
            [cx + p.giro * 0.008, cy + ry * 0.45],
          ],
          0.005
        ),
        0.75
      );
      for (let i = 0; i < 7; i++) {
        const x = cx + (i - 3) * ancho * 0.24 + (r() - 0.5) * 0.012;
        detalle(
          c,
          linea(
            [
              [x, fin + 0.09 + r() * 0.04],
              [x + (r() - 0.5) * 0.012, fin - 0.02],
            ],
            0.004
          ),
          0.9
        );
      }
      break;
    }
    case 'bob':
      casco(1.2, 1.12, 0.8);
      pintar(
        c,
        'pelo',
        poligono([
          [cx - rx * 1.2, cy + 0.01],
          [cx - rx * 1.34, cy - 0.095],
          [cx - rx * 0.5, cy - 0.115],
          [cx + rx * 0.5, cy - 0.115],
          [cx + rx * 1.34, cy - 0.095],
          [cx + rx * 1.2, cy + 0.01],
        ])
      );
      detalle(
        c,
        linea(
          [
            [cx, cy + ry * 0.8],
            [cx + 0.01, cy - 0.09],
          ],
          0.006
        ),
        0.4
      );
      break;
    case 'cola': {
      casco(1.08, 1.08, 0.7);
      const lado = r() - 0.5;
      pintar(c, 'pelo', elipse(cx, cy + 0.012, 0.034, 0.036));
      pintar(c, 'pelo', (g) => {
        g.beginPath();
        g.moveTo(cx - 0.028, cy + 0.015);
        g.bezierCurveTo(
          cx - 0.055 + lado * 0.05,
          cy - 0.07,
          cx - 0.04 + lado * 0.07,
          altoH + 0.02,
          cx + lado * 0.07,
          altoH - 0.07
        );
        g.bezierCurveTo(
          cx + 0.02 + lado * 0.07,
          altoH + 0.02,
          cx + 0.06 + lado * 0.04,
          cy - 0.06,
          cx + 0.028,
          cy + 0.015
        );
        g.fill();
      });
      detalle(
        c,
        linea(
          [
            [cx - 0.026, cy - 0.01],
            [cx + 0.026, cy - 0.012],
          ],
          0.01
        ),
        0.7
      );
      break;
    }
    case 'chongo':
      casco(1.07, 1.06, 0.66);
      pintar(c, 'pelo', elipse(cx + p.giro * 0.01, cy + ry * 0.98, 0.047, 0.042));
      detalle(
        c,
        linea(
          [
            [cx - 0.04, cy + ry * 0.78],
            [cx + 0.04, cy + ry * 0.78],
          ],
          0.008
        ),
        0.6
      );
      break;
    case 'rizado': {
      const R = 1.32 + r() * 0.2;
      pintar(c, 'pelo', elipse(cx, cy + 0.014, rx * R * 0.93, ry * R * 0.86));
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        const s = Math.sin(a);
        if (s < -0.82) continue;
        pintar(
          c,
          'pelo',
          elipse(
            cx + Math.cos(a) * rx * R * 0.93,
            cy + 0.014 + s * ry * R * 0.84,
            0.019 + r() * 0.008,
            0.019 + r() * 0.008
          )
        );
      }
      for (let i = 0; i < 16; i++)
        detalle(c, elipse(cx + (r() - 0.5) * 0.15, cy + (r() - 0.4) * 0.15, 0.011, 0.009), 0.35);
      break;
    }
    case 'gorra':
      casco(1.02, 1.0, 0.6);
      pintar(c, 'ropa', (g) => {
        g.beginPath();
        g.ellipse(cx, cy + 0.02, rx * 1.14, ry * 0.98, 0, 0, Math.PI);
        g.fill();
      });
      // El ajuste de atrás deja ver un arco de pelo.
      pintar(c, 'pelo', elipse(cx, cy + 0.028, 0.033, 0.026));
      pintar(
        c,
        'ropa',
        linea(
          [
            [cx - 0.036, cy + 0.022],
            [cx + 0.036, cy + 0.022],
          ],
          0.012
        )
      );
      detalle(
        c,
        linea(
          [
            [cx, cy + ry * 1.0],
            [cx, cy + 0.06],
          ],
          0.006
        ),
        0.5
      );
      break;
  }
}

/** Las 32 personas del atlas: peinados, prendas, hombros y gestos. */
function repartir(): Persona[] {
  const r = azar(7331);
  const tranquilos: [Peinado, Prenda, number][] = [
    ['corto', 'playera', 0.47],
    ['largo', 'playera', 0.39],
    ['corto', 'saco', 0.49],
    ['cola', 'tirantes', 0.37],
    ['rapado', 'sudadera', 0.46],
    ['ondulado', 'camisa', 0.4],
    ['calvo', 'camisa', 0.48],
    ['bob', 'saco', 0.41],
    ['medio', 'sudadera', 0.45],
    ['chongo', 'vestido', 0.36],
    ['gorra', 'playera', 0.46],
    ['rizado', 'camisa', 0.42],
    ['corto', 'camisa', 0.45],
    ['largo', 'saco', 0.4],
    ['corto', 'sudadera', 0.48],
    ['medio', 'playera', 0.43],
    ['cola', 'sudadera', 0.4],
    ['corto', 'playera', 0.43],
    ['ondulado', 'vestido', 0.37],
    ['rapado', 'saco', 0.5],
    ['bob', 'playera', 0.38],
    ['gorra', 'sudadera', 0.47],
    ['chongo', 'camisa', 0.39],
    ['largo', 'tirantes', 0.37],
  ];
  const activos: [Peinado, Prenda, number, Gesto][] = [
    ['largo', 'playera', 0.39, 'brazo'],
    ['corto', 'camisa', 0.46, 'brazos'],
    ['cola', 'tirantes', 0.37, 'aplauso'],
    ['medio', 'playera', 0.45, 'puno'],
    ['ondulado', 'camisa', 0.39, 'celDer'],
    ['corto', 'sudadera', 0.47, 'celIzq'],
    ['bob', 'playera', 0.4, 'celDos'],
    ['gorra', 'saco', 0.46, 'celAlto'],
  ];
  const vario = () => ({ cx: (r() - 0.5) * 0.03, giro: r() - 0.5 });
  return [
    ...tranquilos.map(([pelo, prenda, hombros]) => ({
      pelo,
      prenda,
      hombros,
      gesto: 'quieto' as Gesto,
      ...vario(),
    })),
    ...activos.map(([pelo, prenda, hombros, gesto]) => ({
      pelo,
      prenda,
      hombros,
      gesto,
      ...vario(),
    })),
  ];
}

/** Desenfoque de caja en dos pasadas del canal alfa (0..1). Sin `ctx.filter`, que Safari viejo no trae. */
function desenfocar(rgba: Uint8ClampedArray, W: number, H: number, r: number): Float32Array {
  let actual = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) actual[i] = rgba[i * 4 + 3]! / 255;
  let otro = new Float32Array(W * H);
  const n = 2 * r + 1;
  const pasada = (largo: number, lineas: number, paso: number, salto: number) => {
    for (let l = 0; l < lineas; l++) {
      const base = l * salto;
      let suma = 0;
      for (let i = -r; i <= r; i++)
        suma += actual[base + Math.min(largo - 1, Math.max(0, i)) * paso]!;
      for (let i = 0; i < largo; i++) {
        otro[base + i * paso] = suma / n;
        suma +=
          actual[base + Math.min(largo - 1, i + r + 1) * paso]! -
          actual[base + Math.max(0, i - r) * paso]!;
      }
    }
    [actual, otro] = [otro, actual];
  };
  for (let k = 0; k < 2; k++) {
    pasada(W, H, 1, W);
    pasada(H, W, W, 1);
  }
  return actual;
}

function pintarAtlas(): Uint8Array<ArrayBuffer> {
  const W = GENTE.columnas * GENTE.celdaW;
  const H = GENTE.filas * GENTE.celdaH;
  const capas: Capas = {
    cubre: lienzo(W, H),
    piel: lienzo(W, H),
    pelo: lienzo(W, H),
    detalle: lienzo(W, H),
  };
  repartir().forEach((p, i) => {
    const col = i % GENTE.columnas;
    const fila = Math.floor(i / GENTE.columnas);
    for (const g of Object.values(capas)) {
      g.save();
      g.beginPath();
      g.rect(col * GENTE.celdaW + 2, fila * GENTE.celdaH + 2, GENTE.celdaW - 4, GENTE.celdaH - 2);
      g.clip();
      g.setTransform(
        PX_M,
        0,
        0,
        -PX_M,
        col * GENTE.celdaW + GENTE.celdaW / 2,
        (fila + 1) * GENTE.celdaH
      );
    }
    persona(capas, p, azar(1009 + i * 97));
    for (const g of Object.values(capas)) g.restore();
  });

  const a = capas.cubre.getImageData(0, 0, W, H).data;
  const s = capas.piel.getImageData(0, 0, W, H).data;
  const h = capas.pelo.getImageData(0, 0, W, H).data;
  const d = capas.detalle.getImageData(0, 0, W, H).data;
  // Filo de contraluz: cuánto vacío hay un poco más arriba en la silueta desenfocada (suave, sin escalones; también toma los costados).
  const difusa = desenfocar(a, W, H, 4);
  const ARRIBA = 5;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    // La textura se lee de abajo hacia arriba (v = 0 es la última fila del lienzo).
    let o = (H - 1 - y) * W * 4;
    let k = y * W * 4 + 3;
    for (let x = 0; x < W; x++, o += 4, k += 4) {
      const cub = a[k]!;
      if (!cub) continue;
      const rim = Math.min(
        1,
        Math.max(0, (0.9 - (y >= ARRIBA ? difusa[(y - ARRIBA) * W + x]! : 0)) * 1.55)
      );
      const luz = rim > 0.02 ? 0.45 + 0.55 * rim : 0.35 * (1 - 0.65 * (d[k]! / 255));
      out[o] = Math.min(cub, s[k]!);
      out[o + 1] = Math.min(cub, h[k]!);
      out[o + 2] = Math.round(luz * cub);
      out[o + 3] = cub;
    }
  }
  for (const g of Object.values(capas)) g.canvas.width = g.canvas.height = 0;
  return out;
}

let _atlas: THREE.DataTexture | null = null;

/** Corre `fn` cuando ya se dibujaron un par de cuadros y el navegador tiene un respiro (o a los 1.5 s, lo que llegue antes). */
function despuesDelPrimerCuadro(fn: () => void) {
  if (typeof requestAnimationFrame === 'undefined') return fn();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const ric = (
        globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
      ).requestIdleCallback;
      if (ric) ric(fn, { timeout: 1500 });
      else setTimeout(fn, 60);
    })
  );
}

/** El atlas de máscaras (se pinta una sola vez). `null` sin documento (servidor). */
export function atlasGente(): THREE.DataTexture | null {
  if (typeof document === 'undefined') return null;
  if (_atlas) return _atlas;
  // Pintar el atlas cuesta: en un teléfono lento retrasaba el primer cuadro más de dos segundos. Se entrega primero una textura
  // vacía (público invisible un instante) y el atlas se pinta DESPUÉS del primer cuadro; al llegar se sube a la misma textura.
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  _atlas = t;
  const pintar = () => {
    if (_atlas !== t) return;
    t.dispose();
    t.image = {
      data: pintarAtlas(),
      width: GENTE.columnas * GENTE.celdaW,
      height: GENTE.filas * GENTE.celdaH,
    };
    t.needsUpdate = true;
  };
  despuesDelPrimerCuadro(pintar);
  return t;
}

let _cerca: THREE.DataTexture | null = null;

/**
 * El atlas de las personas de primer plano (horneado en Blender, ver `arte/cercanos.ts`). La imagen se decodifica aparte: mientras no
 * llega (`userData.listo` falso) el sombreador usa el atlas pintado. `null` sin documento (servidor).
 */
export function atlasCercano(): THREE.DataTexture | null {
  if (typeof document === 'undefined') return null;
  if (_cerca) return _cerca;
  const W = CERCANOS.columnas * CERCANOS.celdaW;
  const H = CERCANOS.filas * CERCANOS.celdaH;
  const datos = new Uint8Array(W * H * 4);
  const t = new THREE.DataTexture(datos, W, H, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  const imagen = new Image();
  imagen.onload = () => {
    // La imagen es opaca (arriba las máscaras, abajo la cobertura): así el navegador no altera los valores al decodificar.
    const g = lienzo(W, H * 2);
    g.drawImage(imagen, 0, 0);
    const px = g.getImageData(0, 0, W, H * 2).data;
    for (let y = 0; y < H; y++) {
      let o = (H - 1 - y) * W * 4;
      let k = y * W * 4;
      let a = (y + H) * W * 4;
      for (let x = 0; x < W; x++, o += 4, k += 4, a += 4) {
        datos[o] = px[k]!;
        datos[o + 1] = px[k + 1]!;
        datos[o + 2] = px[k + 2]!;
        datos[o + 3] = px[a]!;
      }
    }
    g.canvas.width = g.canvas.height = 0;
    t.userData.listo = true;
    t.needsUpdate = true;
  };
  void import('./arte/cercanos').then((m) => {
    imagen.src = m.CERCANOS_URI;
  });
  _cerca = t;
  return t;
}

let _usosCerca = 0;

/** Pide el atlas de primer plano y cuenta quién lo usa (vista desde un asiento). Devolverlo con `soltarCercano`. */
export function tomarCercano(): THREE.DataTexture | null {
  const t = atlasCercano();
  if (t) _usosCerca++;
  return t;
}

/** Ya nadie ve desde un asiento: se libera la textura (GPU y memoria). Se vuelve a armar si se abre otra vez. */
export function soltarCercano(): void {
  if (_usosCerca > 0) _usosCerca--;
  if (_usosCerca > 0 || !_cerca) return;
  _cerca.dispose();
  _cerca = null;
}
