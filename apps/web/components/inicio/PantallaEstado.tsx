import type { CSSProperties, ReactNode } from 'react';
import { Icono } from './Icono';
import styles from './estado.module.scss';

/**
 * Escenario con cortinas y micrófono para las pantallas de estado (404, error). Va a pantalla completa bajo el
 * encabezado transparente; el título es el único `h1` de la página.
 */
export function PantallaEstado({
  kicker,
  conIcono = false,
  titulo,
  texto,
  acciones,
  matiz = 212,
  dorado = false,
}: {
  kicker?: string;
  conIcono?: boolean;
  titulo: string;
  texto: string;
  acciones: ReactNode;
  matiz?: number;
  /** Con la tienda en grande: micrófono de escenario en dorado. */
  dorado?: boolean;
}) {
  const estilo = { '--ev-h': matiz, '--k': 1 } as CSSProperties;
  return (
    <section className={styles.es} style={estilo}>
      <svg
        className={styles.esSvg}
        viewBox="0 0 1200 620"
        preserveAspectRatio="xMidYMax slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="es-haz" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#EADBC0" stopOpacity=".26" />
            <stop offset="1" stopColor="#EADBC0" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="es-cortina" x1="0" x2="1">
            <stop offset="0" stopColor="hsl(2 50% 14%)" />
            <stop offset=".5" stopColor="hsl(2 58% 26%)" />
            <stop offset="1" stopColor="hsl(2 50% 12%)" />
          </linearGradient>
        </defs>
        <path className={styles.esHaz} d="M470 0h260L880 560H320z" fill="url(#es-haz)" />
        <path d="M0 0h190c30 160 40 330 0 620H0z" fill="url(#es-cortina)" opacity=".9" />
        <path d="M1200 0h-190c-30 160-40 330 0 620h190z" fill="url(#es-cortina)" opacity=".9" />
      </svg>
      <svg className={styles.esMic} viewBox="0 0 320 300" aria-hidden="true">
        <ellipse cx="160" cy="270" rx="150" ry="22" fill="#EADBC0" opacity=".22" />
        {dorado ? (
          <>
            <defs>
              <linearGradient id="es-oro" x1="0" x2="1">
                <stop offset="0" stopColor="#A47A2E" />
                <stop offset=".45" stopColor="#F6DFA4" />
                <stop offset="1" stopColor="#B4873A" />
              </linearGradient>
              <pattern id="es-malla" width="6" height="6" patternUnits="userSpaceOnUse">
                <path d="M0 6 6 0M0 0l6 6" stroke="#17140E" strokeOpacity=".45" strokeWidth="1" />
              </pattern>
            </defs>
            <path d="M160 262V150" stroke="#DCB86C" strokeWidth="6" strokeLinecap="round" />
            <path d="M112 266h96" stroke="#DCB86C" strokeWidth="8" strokeLinecap="round" />
            <path d="M146 104h28l-5 50h-18z" fill="#17140E" stroke="#DCB86C" strokeWidth="2" />
            <rect x="132" y="38" width="56" height="70" rx="28" fill="url(#es-oro)" />
            <rect x="132" y="38" width="56" height="70" rx="28" fill="url(#es-malla)" />
            <path d="M132 76h56" stroke="#17140E" strokeWidth="5" />
          </>
        ) : (
          <g stroke="#EADBC0" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".92">
            <path d="M160 266V120" />
            <path d="M160 120c0-38 40-48 40-12" />
            <rect x="190" y="82" width="24" height="46" rx="12" fill="#EADBC0" stroke="none" />
            <path d="M120 268h80" />
          </g>
        )}
      </svg>
      <div className={styles.esIn}>
        {conIcono ? (
          <i className={styles.esIc}>
            <Icono nombre="warning-circle-fill" tam={34} />
          </i>
        ) : null}
        {kicker ? <p className={styles.esK}>{kicker}</p> : null}
        <h1>{titulo}</h1>
        <p className={styles.esT}>{texto}</p>
        <div className={styles.esA}>{acciones}</div>
      </div>
    </section>
  );
}
