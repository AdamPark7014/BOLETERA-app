'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { V4SrOnly } from '@boletera/ui';
import { pesosDeCentavos, pesosEje } from '../../_listas/dinero';
import { diaCorto, diaMes, diaSemanaDia } from '../../_listas/fechas';
import { indicesDeEje, type Barra, type Barras } from '../../_listas/serie';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import styles from './BarrasDia.module.scss';

const SUPERIOR = 30;
const INFERIOR = 28;

/** Esquinas de arriba redondeadas (4 px) y la base recta, pegada al eje. */
function trazoBarra(x: number, y: number, w: number, h: number): string {
  const r = Math.max(0, Math.min(4, w / 2, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Venta por día: una barra por día de México, una sola tinta; el mejor día en champaña con su etiqueta directa y
 * hoy (en curso) en gris. Pasa el dedo o el cursor, o usa las flechas, para leer cada día. La suma de las barras es
 * exactamente el total de la tarjeta.
 */
export function BarrasDia({
  datos,
  etiqueta,
  total,
}: {
  datos: Barras;
  /** Qué mide la gráfica, para el lector de pantalla («Venta de los últimos 30 días»). */
  etiqueta: string;
  total: string;
}) {
  const nuevo = usePanelNuevo();
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(880);
  const [activo, setActivo] = useState<number | null>(null);
  const idTabla = useId();

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setAncho(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const angosto = ancho < 560;
  const alto = angosto ? 208 : 272;
  const izquierda = angosto ? 46 : 64;
  const derecha = 6;
  const areaW = Math.max(120, ancho - izquierda - derecha);
  const areaH = alto - SUPERIOR - INFERIOR;
  const { barras, techo, mejor } = datos;
  const n = barras.length;
  const ranura = areaW / Math.max(1, n);
  const anchoBarra =
    n <= 10 ? Math.min(44, ranura * 0.56) : ranura >= 5 ? ranura - 2 : Math.max(1.5, ranura * 0.62);

  const marcasY = useMemo(
    () => [0.5, 1].map((k) => ({ k, texto: pesosEje((techo * k) / 100) })),
    [techo]
  );
  const marcasX = useMemo(
    () => indicesDeEje(n, Math.max(3, Math.floor(areaW / (angosto ? 64 : 84)))),
    [n, areaW, angosto]
  );

  const indiceEn = useCallback(
    (clientX: number) => {
      const el = caja.current;
      if (!el) return null;
      const x = clientX - el.getBoundingClientRect().left - izquierda;
      if (x < 0 || x > areaW) return null;
      return Math.min(n - 1, Math.max(0, Math.floor(x / ranura)));
    },
    [areaW, izquierda, n, ranura]
  );

  const alTeclado = (e: KeyboardEvent<HTMLDivElement>) => {
    const ultimo = n - 1;
    let sig: number | null = null;
    if (e.key === 'ArrowRight') sig = activo == null ? 0 : Math.min(ultimo, activo + 1);
    else if (e.key === 'ArrowLeft') sig = activo == null ? ultimo : Math.max(0, activo - 1);
    else if (e.key === 'Home') sig = 0;
    else if (e.key === 'End') sig = ultimo;
    else if (e.key === 'Escape') {
      setActivo(null);
      return;
    }
    if (sig != null) {
      e.preventDefault();
      setActivo(sig);
    }
  };

  const describir = (b: Barra) =>
    `${diaCorto(b.fecha)}${b.esHoy ? ' (hoy, en curso)' : ''}: ${pesosDeCentavos(b.monto)}, ${b.ordenes} ${b.ordenes === 1 ? 'orden' : 'órdenes'}`;

  const sel = activo != null ? barras[activo] : null;
  const xDe = (i: number) => izquierda + i * ranura + (ranura - anchoBarra) / 2;
  const cx = (i: number) => izquierda + i * ranura + ranura / 2;

  const etiquetaMejor = (() => {
    if (!mejor) return null;
    const i = barras.indexOf(mejor);
    const texto = angosto
      ? `Mejor día · ${diaMes(mejor.fecha)}`
      : `Mejor día · ${diaCorto(mejor.fecha)} · ${pesosDeCentavos(mejor.monto)}`;
    const y = SUPERIOR + areaH * (1 - mejor.alto) - 10;
    const derecho = cx(i) > izquierda + areaW * 0.55;
    return {
      texto,
      x: derecho ? Math.min(cx(i) + 4, ancho - 2) : Math.max(cx(i) - 4, izquierda),
      y: Math.max(14, y),
      derecho,
    };
  })();

  return (
    <div className={styles.caja}>
      <div
        ref={caja}
        className={styles.lienzo}
        style={{ height: alto }}
        tabIndex={0}
        role="group"
        aria-label={`${etiqueta}. Total ${total}. Usa las flechas para recorrer los días.`}
        onKeyDown={alTeclado}
        onBlur={() => setActivo(null)}
        onPointerMove={(e) => setActivo(indiceEn(e.clientX))}
        onPointerLeave={() => setActivo(null)}
        onPointerDown={(e) => setActivo(indiceEn(e.clientX))}
      >
        <svg
          width={ancho}
          height={alto}
          viewBox={`0 0 ${ancho} ${alto}`}
          aria-hidden="true"
          focusable="false"
        >
          {marcasY.map(({ k, texto }) => {
            const y = SUPERIOR + areaH * (1 - k);
            return (
              <g key={k}>
                <line
                  x1={izquierda}
                  x2={ancho - derecha}
                  y1={y}
                  y2={y}
                  className={styles.rejilla}
                />
                <text x={izquierda - 10} y={y + 4} textAnchor="end" className={styles.eje}>
                  {texto}
                </text>
              </g>
            );
          })}
          <line
            x1={izquierda}
            x2={ancho - derecha}
            y1={SUPERIOR + areaH}
            y2={SUPERIOR + areaH}
            className={styles.base}
          />
          <text x={izquierda - 10} y={SUPERIOR + areaH + 4} textAnchor="end" className={styles.eje}>
            $0
          </text>
          {activo != null ? (
            <rect
              x={izquierda + activo * ranura}
              y={SUPERIOR}
              width={ranura}
              height={areaH}
              className={styles.foco}
            />
          ) : null}
          {barras.map((b, i) => {
            const h = b.monto > 0 ? Math.max(2, areaH * b.alto) : 0;
            const clase = b.esMejor ? styles.mejor : b.esHoy ? styles.hoy : styles.barra;
            if (b.monto <= 0) {
              return (
                <rect
                  key={b.fecha}
                  x={xDe(i)}
                  y={SUPERIOR + areaH - 1.5}
                  width={anchoBarra}
                  height={1.5}
                  className={styles.cero}
                />
              );
            }
            return (
              <path
                key={b.fecha}
                d={trazoBarra(xDe(i), SUPERIOR + areaH - h, anchoBarra, h)}
                className={`${clase} ${activo === i ? styles.activa : ''}`}
              />
            );
          })}
          {marcasX.map((i) => {
            const b = barras[i]!;
            const ultima = i === n - 1;
            const texto =
              ultima && b.esHoy ? 'hoy' : n <= 7 ? diaSemanaDia(b.fecha) : diaMes(b.fecha);
            const ancla = i === 0 ? 'start' : ultima ? 'end' : 'middle';
            const x =
              i === 0
                ? Math.max(cx(i) - ranura / 2, izquierda)
                : ultima
                  ? Math.min(cx(i) + ranura / 2, ancho - derecha)
                  : cx(i);
            return (
              <text key={b.fecha} x={x} y={alto - 8} textAnchor={ancla} className={styles.eje}>
                {texto}
              </text>
            );
          })}
          {etiquetaMejor ? (
            <text
              x={etiquetaMejor.x}
              y={etiquetaMejor.y}
              textAnchor={etiquetaMejor.derecho ? 'end' : 'start'}
              className={styles.etiquetaMejor}
            >
              {etiquetaMejor.texto}
            </text>
          ) : null}
        </svg>
        {sel && activo != null ? (
          <div
            className={styles.globo}
            style={{
              left: Math.min(Math.max(cx(activo), 90), ancho - 90),
              top: Math.max(0, SUPERIOR + areaH * (1 - sel.alto) - 96),
            }}
          >
            <b>{diaCorto(sel.fecha)}</b>
            {sel.esHoy ? <span className={styles.nota}>Hoy, en curso</span> : null}
            <span className={styles.cifra}>{pesosDeCentavos(sel.monto)}</span>
            <span className={styles.nota}>
              {sel.ordenes} {sel.ordenes === 1 ? 'orden' : 'órdenes'}
              {sel.monto > 0 && sel.neto !== sel.monto
                ? ` · neto ${pesosDeCentavos(sel.neto)}`
                : ''}
            </span>
          </div>
        ) : null}
      </div>
      <p className={styles.leyenda}>
        {mejor ? (
          <span>
            <i className={styles.puntoMejor} aria-hidden="true" />
            Mejor día
          </span>
        ) : null}
        {/* Panel nuevo: sin ventas hoy, o si hoy es el mejor día, no hay barra de ese color que explicar. */}
        {barras.some((b) => b.esHoy && (!nuevo || (b.monto > 0 && !b.esMejor))) ? (
          <span>
            <i className={styles.puntoHoy} aria-hidden="true" />
            Hoy, en curso
          </span>
        ) : null}
      </p>
      <div aria-live="polite" className={styles.vivo}>
        {sel ? <V4SrOnly>{describir(sel)}</V4SrOnly> : null}
      </div>
      {/* La tabla va dentro de una caja de 1 px recortada: una tabla suelta no respeta ese tamaño y estiraba la página en el teléfono. */}
      <div className={styles.tabla}>
        <table aria-label={`${etiqueta}, por día`} id={idTabla}>
          <caption>{etiqueta}</caption>
          <thead>
            <tr>
              <th scope="col">Día</th>
              <th scope="col">Venta</th>
              <th scope="col">Órdenes</th>
              <th scope="col">Neto</th>
            </tr>
          </thead>
          <tbody>
            {barras.map((b) => (
              <tr key={b.fecha}>
                <th scope="row">{diaCorto(b.fecha)}</th>
                <td>{pesosDeCentavos(b.monto)}</td>
                <td>{b.ordenes}</td>
                <td>{pesosDeCentavos(b.neto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
