// El plano 2D de la página de recinto, como SVG para una imagen: el escenario, las zonas de pie con su contorno y
// cada butaca como un punto del color de su zona. Una ruta por zona: miles de butacas sin miles de nodos.

type Seccion = {
  color?: string | null;
  seats: { x: number; y: number }[];
  shape?: { points?: [number, number][] | number[][] } | null;
};

type Escenario = { x: number; y: number; width: number; height?: number } | null | undefined;

const COLOR = /^#[0-9a-f]{3,8}$/i;
const n = (v: number) => Math.round(v * 10) / 10;

/** Separación típica entre butacas vecinas de una fila, para dibujar el punto a su tamaño. */
function paso(secciones: Seccion[]): number {
  const saltos: number[] = [];
  for (const s of secciones) {
    for (let i = 1; i < s.seats.length && saltos.length < 400; i++) {
      const d = Math.hypot(s.seats[i]!.x - s.seats[i - 1]!.x, s.seats[i]!.y - s.seats[i - 1]!.y);
      if (d > 0.5) saltos.push(d);
    }
  }
  saltos.sort((a, b) => a - b);
  return saltos[Math.floor(saltos.length / 2)] ?? 20;
}

export function dibujoPlano(secciones: Seccion[], escenario: Escenario): string {
  const lado = paso(secciones) * 0.72;
  const xs: number[] = [];
  const ys: number[] = [];
  const meter = (x: number, y: number) => {
    xs.push(x);
    ys.push(y);
  };
  const cuerpo: string[] = [];
  for (const s of secciones) {
    const color = s.color && COLOR.test(s.color) ? s.color : '#d9b45a';
    const contorno = (s.shape?.points ?? []) as number[][];
    if (s.seats.length === 0 && contorno.length >= 3) {
      contorno.forEach(([x, y]) => meter(x!, y!));
      const puntos = contorno.map(([x, y]) => `${n(x!)},${n(y!)}`).join(' ');
      cuerpo.push(
        `<polygon points="${puntos}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="${n(lado / 3)}"/>`
      );
    }
    if (s.seats.length) {
      const d = s.seats
        .map((a) => {
          meter(a.x, a.y);
          return `M${n(a.x - lado / 2)} ${n(a.y - lado / 2)}h${n(lado)}v${n(lado)}h${n(-lado)}z`;
        })
        .join('');
      cuerpo.push(`<path d="${d}" fill="${color}"/>`);
    }
  }
  if (escenario) {
    // Alto suficiente para que se lea la palabra; crece hacia atrás, lejos de las butacas.
    const alto = Math.max(escenario.height ?? 0, lado * 7);
    const arriba = escenario.y + (escenario.height ?? 0) - alto;
    meter(escenario.x, arriba);
    meter(escenario.x + escenario.width, arriba + alto);
    cuerpo.push(
      `<rect x="${n(escenario.x)}" y="${n(arriba)}" width="${n(escenario.width)}" height="${n(alto)}" rx="${n(lado / 2)}" fill="#3a3326" stroke="#d9b45a" stroke-width="${n(lado / 4)}"/>`,
      `<text x="${n(escenario.x + escenario.width / 2)}" y="${n(arriba + alto / 2)}" fill="#f2e6c4" font-family="sans-serif" font-size="${n(Math.min(alto * 0.6, escenario.width / 7))}" text-anchor="middle" dominant-baseline="central">Escenario</text>`
    );
  }
  if (xs.length === 0) return '';
  const margen = lado * 2;
  // Con bucle y no con `Math.min(...xs)`: decenas de miles de butacas desbordan la pila.
  const [x0, x1] = extremos(xs);
  const [y0, y1] = extremos(ys);
  const ancho = n(x1 - x0 + margen * 2);
  const alto = n(y1 - y0 + margen * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0 - margen)} ${n(y0 - margen)} ${ancho} ${alto}" width="${ancho}" height="${alto}">${cuerpo.join('')}</svg>`;
}

function extremos(l: number[]): [number, number] {
  let min = l[0]!;
  let max = l[0]!;
  for (const v of l) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}
