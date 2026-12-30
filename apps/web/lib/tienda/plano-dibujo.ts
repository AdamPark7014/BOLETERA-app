// El plano 2D de la página de recinto, como SVG para una imagen: el escenario, las zonas de pie con su contorno y
// cada butaca como un punto del color de su zona. Una ruta por zona: miles de butacas sin miles de nodos.

type Seccion = {
  id?: string;
  name?: string;
  color?: string | null;
  seats: { x: number; y: number }[];
  shape?: { points?: [number, number][] | number[][] } | null;
};

type Escenario =
  | { x: number; y: number; width: number; height?: number; depth?: number; kind?: string }
  | null
  | undefined;

/** Los lugares de una zona sin butaca numerada (`components/seatmap/lugares-zona.ts`). */
type Lugares = { lineas: [number, number][][]; paso: number };

/** Lado del cuadrito en proporción al paso, igual que al comprar. */
const LADO_LUGAR = 0.68;

const COLOR = /^#[0-9a-f]{3,8}$/i;
const n = (v: number) => Math.round(v * 10) / 10;

/**
 * Lugar libre alrededor de una butaca, para dibujar el punto a su tamaño: la distancia a su vecina más cercana, sea de su
 * fila, de la de atrás o de su mesa. Se mide en una muestra.
 */
function paso(secciones: Seccion[]): number {
  const saltos: number[] = [];
  const cada = Math.max(1, Math.ceil(secciones.reduce((a, s) => a + s.seats.length, 0) / 400));
  for (const s of secciones) {
    for (let i = 0; i < s.seats.length; i += cada) {
      const a = s.seats[i]!;
      let cerca = Infinity;
      for (const b of s.seats) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 0.5 && d < cerca) cerca = d;
      }
      if (cerca < Infinity) saltos.push(cerca);
    }
  }
  saltos.sort((a, b) => a - b);
  return saltos[Math.floor(saltos.length / 4)] ?? 20;
}

export function dibujoPlano(
  secciones: Seccion[],
  escenario: Escenario,
  /** Por id de sección: el cupo de cada zona se dibuja lugar por lugar, un guion del trazo por persona. */
  lugares?: ReadonlyMap<string, Lugares>
): string {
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
      const suyos = lugares?.get(s.id ?? '');
      if (suyos) {
        const cuadro = suyos.paso * LADO_LUGAR;
        const d = suyos.lineas
          .map((l) => `M${l.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`)
          .join('');
        cuerpo.push(
          `<path d="${d}" fill="none" stroke="${color}" stroke-width="${cuadro.toFixed(2)}" stroke-dasharray="${cuadro.toFixed(2)} ${(suyos.paso - cuadro).toFixed(2)}"/>`
        );
      }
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
    const hondo = escenario.height ?? escenario.depth ?? 0;
    const alto = Math.max(hondo, lado * 7);
    const arriba = escenario.y + hondo - alto;
    meter(escenario.x, arriba);
    meter(escenario.x + escenario.width, arriba + alto);
    cuerpo.push(
      `<rect x="${n(escenario.x)}" y="${n(arriba)}" width="${n(escenario.width)}" height="${n(alto)}" rx="${n(lado / 2)}" fill="#3a3326" stroke="#d9b45a" stroke-width="${n(lado / 4)}"/>`,
      `<text x="${n(escenario.x + escenario.width / 2)}" y="${n(arriba + alto / 2)}" fill="#f2e6c4" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-weight="600" font-size="${n(Math.min(alto * 0.6, escenario.width / 7, lado * 12))}" text-anchor="middle" dominant-baseline="central">${escenario.kind === 'field' ? 'Pista' : 'Escenario'}</text>`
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
