// Mapa esquemático de México de la maqueta (contorno aproximado) con un pin por ciudad. Cada pin es un enlace.

import { plegar } from '@/lib/tienda/portada';

const BORDE =
  '-117.12,32.53 -114.72,32.72 -114.81,32.49 -111.07,31.33 -108.21,31.33 -108.21,31.78 -106.53,31.78 -104.9,30.6 -104.4,29.57 -103.1,28.98 -102.4,29.77 -101.4,29.77 -100.66,29.1 -99.5,27.5 -99.1,26.4 -97.4,25.87 -97.15,25.96 -97.5,24.5 -97.75,23 -97.85,22.25 -97.35,21 -96.4,19.9 -95.9,18.9 -94.5,18.17 -93,18.45 -91.8,18.65 -91,19.2 -90.7,19.9 -90.4,21 -89,21.35 -88,21.55 -87.1,21.55 -86.8,21.2 -87,20.5 -87.5,20.1 -87.45,19.5 -87.75,18.7 -88.3,18.5 -89.15,17.95 -89.15,17.82 -90.98,17.82 -90.98,17.25 -91.44,17.25 -90.4,16.1 -91.73,16.07 -92.2,15.26 -92.25,14.55 -93.9,16 -94.7,16.2 -96,15.7 -97.8,16 -99.9,16.85 -101.6,17.65 -103.5,18.3 -105,19.4 -105.7,20.45 -105.3,20.8 -105.65,21.5 -106.4,23.2 -107.9,24.6 -109.4,25.7 -109.45,26.7 -110.5,27.9 -112.2,29 -113.1,31.1 -114.8,31.85 -114.85,31.3 -114.7,30.2 -113.5,29 -112.7,27.9 -111.9,26.9 -111.3,25.9 -110.7,24.9 -110.3,24.2 -109.4,23.45 -109.9,22.9 -110.3,23.4 -112.1,24.8 -112.3,26 -113.6,26.7 -115.05,27.85 -114.1,28.5 -115.7,29.8 -116.1,30.5 -116.7,31.7';

/** [longitud, latitud, x del nombre, y del nombre, ancla, desplazamiento x, desplazamiento y] */
type Sitio = [number, number, number, number, 'start' | 'middle' | 'end', number, number];

const CIUDADES: Record<string, Sitio> = {
  puebla: [-98.2, 19.04, 14, 22, 'start', 16, 10],
  'ciudad de mexico': [-99.13, 19.43, -18, 24, 'end', -6, 4],
  guadalajara: [-103.35, 20.67, -18, 14, 'end', -6, 2],
  monterrey: [-100.31, 25.68, 20, 5, 'start', 0, 0],
  queretaro: [-100.39, 20.59, 8, -20, 'start', 9, -6],
  merida: [-89.62, 20.97, -4, 34, 'middle', 0, 0],
  leon: [-101.68, 21.12, -14, -16, 'end', -10, -9],
  tijuana: [-117.02, 32.52, 20, 16, 'start', 8, 12],
  cancun: [-86.85, 21.16, 10, -22, 'end', 0, 0],
  oaxaca: [-96.72, 17.07, 0, 34, 'middle', 0, 0],
};

const xy = (lon: number, lat: number): [number, number] => [
  Math.round(((lon + 118) * 26.4 + 6) * 10) / 10,
  Math.round(((33 - lat) * 28.6 + 14) * 10) / 10,
];

const CONTORNO = BORDE.split(' ')
  .map((p) => {
    const [lon = 0, lat = 0] = p.split(',').map(Number);
    return xy(lon, lat).join(',');
  })
  .join('L');

/** Qué tan lejos quedan dos ciudades en el mapa; la desconocida va al final. */
export function distanciaEntre(a: string, b: string): number {
  const x = CIUDADES[plegar(a)];
  const y = CIUDADES[plegar(b)];
  return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1]) : 999;
}

export type PinCiudad = { ciudad: string; numero: number; href: string; activa?: boolean };

export function MapaMexico({
  pines,
  ruta = false,
  titulo,
  nota,
}: {
  pines: PinCiudad[];
  /** Une los pines en el orden dado (el recorrido de una gira). */
  ruta?: boolean;
  titulo: string;
  nota: string;
}) {
  const puestos = pines.flatMap((p) => {
    const s = CIUDADES[plegar(p.ciudad)];
    if (!s) return [];
    const [rx, ry] = xy(s[0], s[1]);
    return [{ ...p, s, rx, ry, x: rx + s[5], y: ry + s[6] }];
  });
  if (!puestos.length) return null;
  const camino = puestos.reduce((d, p, i) => {
    if (i === 0) return `M${p.x},${p.y}`;
    const a = puestos[i - 1]!;
    return `${d}Q${(a.x + p.x) / 2},${(a.y + p.y) / 2 - (p.x - a.x) * 0.22} ${p.x},${p.y}`;
  }, '');

  return (
    <div className="l-mapa">
      <svg className="mx" viewBox="0 0 850 560" role="group" aria-label={titulo}>
        <path
          d={`M${CONTORNO}Z`}
          fill="#1b1a21"
          stroke="#8b7442"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {ruta && puestos.length > 1 ? (
          <path
            d={camino}
            fill="none"
            stroke="#f6dfa4"
            strokeOpacity=".75"
            strokeWidth="2.2"
            strokeDasharray="3 8"
            strokeLinecap="round"
          />
        ) : null}
        {puestos.map((p) => (
          <a
            key={p.ciudad}
            className={p.activa ? 'mx-p on' : 'mx-p'}
            href={p.href}
            aria-label={`${p.ciudad}: ${ruta ? `parada ${p.numero}` : `${p.numero} eventos`}`}
          >
            {p.x !== p.rx || p.y !== p.ry ? (
              <>
                <path d={`M${p.rx},${p.ry}L${p.x},${p.y}`} stroke="#dcb86c" strokeWidth="1.5" />
                <circle cx={p.rx} cy={p.ry} r="3" fill="#dcb86c" />
              </>
            ) : null}
            <circle className="mx-toque" cx={p.x} cy={p.y} r="22" fill="transparent" />
            <circle
              className="mx-punto"
              cx={p.x}
              cy={p.y}
              r={ruta ? 13 : Math.round(9 + Math.min(10, Math.sqrt(p.numero) * 1.5))}
              fill={p.activa ? '#fff3cf' : '#dcb86c'}
              stroke="#0b0a08"
              strokeWidth="2.5"
            />
            <text className="mx-num" x={p.x} y={p.y + 4} textAnchor="middle" fill="#1a1205">
              {p.numero}
            </text>
            <text className="mx-n" x={p.x + p.s[2]} y={p.y + p.s[3]} textAnchor={p.s[4]}>
              {p.ciudad === 'Ciudad de México' ? 'CDMX' : p.ciudad}
            </text>
          </a>
        ))}
      </svg>
      <p>{nota}</p>
    </div>
  );
}
