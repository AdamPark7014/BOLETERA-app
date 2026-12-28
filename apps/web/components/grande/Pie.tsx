'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Logo } from './Barra';
import { Ico } from './iconos';

export type ColumnaPie = { titulo: string; enlaces: { texto: string; href: string }[] };

/** Pie completo. En teléfono las columnas se pliegan; en pantallas anchas quedan abiertas. */
export function Pie({
  columnas,
  anio,
  muestra,
}: {
  columnas: ColumnaPie[];
  anio: number;
  /** Hay eventos de muestra en pantalla: se dice. */
  muestra: boolean;
}) {
  const pie = useRef<HTMLElement>(null);

  useEffect(() => {
    const ancho = window.matchMedia('(min-width: 700px)');
    const poner = () =>
      pie.current?.querySelectorAll('details').forEach((d) => (d.open = ancho.matches));
    poner();
    ancho.addEventListener('change', poner);
    return () => ancho.removeEventListener('change', poner);
  }, []);

  return (
    <footer className="pie" ref={pie}>
      <div className="w">
        <div className="pie-marca">
          <Logo />
          <p>Boletos de conciertos, teatro, deportes, comedia, familiar y festivales en México.</p>
        </div>
        <div className="pie-cols">
          {columnas
            .filter((c) => c.enlaces.length)
            .map((c) => (
              <details key={c.titulo} className="pc-col" open>
                <summary
                  onClick={(e) => {
                    if (window.matchMedia('(min-width: 700px)').matches) e.preventDefault();
                  }}
                >
                  <h3>{c.titulo}</h3>
                  <Ico id="abajo" />
                </summary>
                <ul>
                  {c.enlaces.map((e) => (
                    <li key={e.href + e.texto}>
                      <Link href={e.href} prefetch={false}>
                        {e.texto}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
        </div>
        <div className="pie-legal">
          <span>
            © {anio} Black Ticket
            {muestra
              ? ' · Los eventos marcados «Ejemplo» son de muestra: sus boletos no valen para entrar.'
              : ''}
          </span>
          <Link className="pie-creditos" href="/creditos" prefetch={false}>
            Créditos de fotos
          </Link>
        </div>
      </div>
    </footer>
  );
}
