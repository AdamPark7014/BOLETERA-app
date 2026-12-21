// Arte de la entrada: un auditorio visto desde arriba, hecho con puntos (cada punto es una butaca).
// Es decorativo y estático: se calcula una sola vez y sale como pocos trazos, no como miles de nodos.

const ANCHO = 845;
const ALTO = 700;
const CX = 421;
const CY = 170;
const PASO = 4.7;

type Cuña = readonly [number, number];
type Banda = {
  desde: number;
  hasta: number;
  cuñas: readonly Cuña[];
  color: string;
  centro: string;
};

// Grados medidos desde la vertical hacia abajo; los pasillos quedan entre cuña y cuña.
const BANDAS: readonly Banda[] = [
  {
    desde: 108,
    hasta: 212,
    cuñas: [
      [-50, -17],
      [-14, 14],
      [17, 50],
    ],
    color: '#d9c291',
    centro: '#f4e3b9',
  },
  {
    desde: 230,
    hasta: 338,
    cuñas: [
      [-54, -32],
      [-29, -10],
      [-7, 7],
      [10, 29],
      [32, 54],
    ],
    color: '#bda477',
    centro: '#d9c291',
  },
  {
    desde: 356,
    hasta: 438,
    cuñas: [
      [-56, -34],
      [-31, -11],
      [-8, 8],
      [11, 31],
      [34, 56],
    ],
    color: '#977f59',
    centro: '#b59c70',
  },
  {
    desde: 456,
    hasta: 500,
    cuñas: [
      [-58, -35],
      [-32, -11],
      [-8, 8],
      [11, 32],
      [35, 58],
    ],
    color: '#6d5a3f',
    centro: '#85704f',
  },
];

/** Cada fila es un arco con trazo punteado (puntos redondos): una sola instrucción por fila. */
function trazo(desde: number, hasta: number, a0: number, a1: number): string {
  const partes: string[] = [];
  for (let r = desde; r <= hasta; r += PASO) {
    const t0 = (a0 * Math.PI) / 180;
    const t1 = (a1 * Math.PI) / 180;
    const x0 = (CX + r * Math.sin(t0)).toFixed(1);
    const y0 = (CY + r * Math.cos(t0)).toFixed(1);
    const x1 = (CX + r * Math.sin(t1)).toFixed(1);
    const y1 = (CY + r * Math.cos(t1)).toFixed(1);
    partes.push(`M${x0} ${y0}A${r} ${r} 0 0 0 ${x1} ${y1}`);
  }
  return partes.join('');
}

const SECCIONES = BANDAS.flatMap((b, i) =>
  b.cuñas.map(([a0, a1], j) => ({
    clave: `${i}-${j}`,
    d: trazo(b.desde, b.hasta, a0, a1),
    color: a0 < 0 && a1 > 0 ? b.centro : Math.abs(a0 + a1) / 2 < 16 ? b.centro : b.color,
  }))
);

export function ArcoButacas({ className, recorte }: { className?: string; recorte?: boolean }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      preserveAspectRatio={recorte ? 'xMidYMin slice' : 'xMidYMin meet'}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="escenario" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5c4e3b" />
          <stop offset="1" stopColor="#8d7757" />
        </linearGradient>
        <linearGradient id="desvanece" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.55" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <mask id="mascara">
          <rect width={ANCHO} height={ALTO} fill="url(#desvanece)" />
        </mask>
      </defs>
      <rect x={338} y={123} width={168} height={100} rx={10} fill="url(#escenario)" />
      <rect x={349} y={217} width={146} height={4} rx={2} fill="#f6e8c4" />
      <g
        mask="url(#mascara)"
        fill="none"
        strokeLinecap="round"
        strokeWidth={3.4}
        strokeDasharray={`0 ${PASO}`}
      >
        {SECCIONES.map((s) => (
          <path key={s.clave} d={s.d} stroke={s.color} />
        ))}
      </g>
    </svg>
  );
}
