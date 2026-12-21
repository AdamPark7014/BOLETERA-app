'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { V4Card } from '@boletera/ui';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { cuenta } from '../../_listas/dinero';
import { diaMesDeClave, proximasFechas, type Evento } from './eventos';
import s from './eventos.module.scss';

const LARGO_MES: Record<string, string> = {
  ENE: 'enero',
  FEB: 'febrero',
  MAR: 'marzo',
  ABR: 'abril',
  MAY: 'mayo',
  JUN: 'junio',
  JUL: 'julio',
  AGO: 'agosto',
  SEP: 'septiembre',
  OCT: 'octubre',
  NOV: 'noviembre',
  DIC: 'diciembre',
};

/**
 * «Próximas fechas»: hasta 28 días desde hoy con la portada de cada evento (anillo con su color), «+N» si hay varios el
 * mismo día y, al final, cuántos quedan después. Toda la tira es de eventos reales; un día sin eventos no se inventa nada.
 * Cuántos días se ven depende del ancho que hay (28, 21, 14 o 7): la tira no se desliza de lado salvo en el teléfono,
 * donde la tira se arrastra con el dedo: caben cinco fechas completas (seis en pantallas anchas) y, de la siguiente, asoman
 * 24 px con un desvanecido a la derecha, que avisa que la tira sigue sin poner un botón. Al llegar al final el desvanecido se quita.
 */
export function ProximasFechas({ proximos, hoy }: { proximos: readonly Evento[]; hoy: string }) {
  const caja = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(28);
  const [celda, setCelda] = useState<number | null>(null);
  const [alFinal, setAlFinal] = useState(false);
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => {
      if (window.matchMedia('(max-width: 720px)').matches) {
        // Fechas completas más 24 px de la siguiente: tantas como quepan con 44 px cada una y 8 px entre sí (cinco o seis).
        // La primera empieza a 8 px del borde y la que asoma queda a 24 px del borde derecho.
        let k = 8;
        while (k > 4 && (el.clientWidth - 32 - 8 * k) / k < 44) k--;
        setCelda(Math.floor(((el.clientWidth - 32 - 8 * k) / k) * 100) / 100);
        setN(k * 2);
        setAlFinal(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
        return;
      }
      setAlFinal(true);
      setCelda(null);
      const celda = window.matchMedia('(pointer: coarse)').matches ? 52 : 38;
      const cabe = Math.floor((el.clientWidth - 16 - 92) / celda);
      setN(cabe >= 28 ? 28 : cabe >= 21 ? 21 : cabe >= 14 ? 14 : 7);
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tira = useMemo(() => proximasFechas(proximos, hoy, n), [proximos, hoy, n]);
  return (
    <V4Card className={s.tiraCard} aria-labelledby="ev-tira">
      <header className={s.tiraCabeza}>
        <h2 id="ev-tira">Próximas fechas</h2>
        <span>
          {diaMesDeClave(tira.desde)} – {diaMesDeClave(tira.hasta)} ·{' '}
          {tira.enVentana === 1 ? '1 evento' : `${cuenta(tira.enVentana)} eventos`}
        </span>
      </header>
      <div
        ref={caja}
        className={s.tiraScroll}
        data-scroll-x=""
        data-final={alFinal ? '' : undefined}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAlFinal(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
        }}
      >
        <div
          className={s.tira}
          role="list"
          aria-label={`Próximos ${n} días`}
          style={{
            ['--n' as string]: n,
            ['--celda' as string]: celda ? `${celda}px` : undefined,
          }}
        >
          {tira.dias.map((d, i) => {
            const primero = d.eventos[0];
            const extra = d.eventos.length - 1;
            const mesLargo = d.mes ? (LARGO_MES[d.mes] ?? d.mes.toLowerCase()) : '';
            const etiqueta = primero
              ? `${d.dia} de ${mesLargo || ''}${d.esHoy ? ', hoy' : ''}: ${primero.titulo}${extra > 0 ? ` y ${extra} más` : ''}`
              : `${d.dia}${d.esHoy ? ', hoy' : ''}, sin eventos`;
            const clases = [
              s.dia,
              d.finDeSemana ? s.finde : '',
              d.esHoy ? s.hoy : '',
              primero ? s.conEvento : '',
            ]
              .filter(Boolean)
              .join(' ');
            const contenido = (
              <>
                {primero ? (
                  <span
                    className={s.anillo}
                    style={{ ['--v4-ev-h' as string]: matizDeEvento(primero.artwork) }}
                  >
                    <span className={s.anilloArte}>
                      <EventoArte
                        artwork={primero.artwork}
                        imagen={primero.imagen}
                        variante="icon"
                        sizes="40px"
                        ancho={40}
                        circulo
                      />
                    </span>
                    {extra > 0 ? (
                      <span className={s.mas} aria-hidden="true" data-n={extra} />
                    ) : null}
                  </span>
                ) : null}
                <b>{d.dia}</b>
                {d.esHoy ? <small className={s.hoyMarca} aria-hidden="true" /> : null}
              </>
            );
            return (
              <div
                key={d.clave}
                role="listitem"
                className={clases}
                style={{ gridColumn: i + 1, gridRow: 2 }}
              >
                {primero ? (
                  <Link
                    href={`/events/${primero.id}`}
                    className={s.diaEnlace}
                    aria-label={etiqueta}
                    title={d.eventos.map((e) => e.titulo).join(' · ')}
                  >
                    {contenido}
                  </Link>
                ) : (
                  <span className={s.diaEnlace} aria-label={etiqueta}>
                    {contenido}
                  </span>
                )}
              </div>
            );
          })}
          {tira.dias.map((d, i) =>
            d.mes ? (
              <span
                key={`m-${d.clave}`}
                className={s.mes}
                style={{ gridColumn: i + 1, gridRow: 1 }}
              >
                {d.mes}
              </span>
            ) : null
          )}
          <span className={s.mes} style={{ gridColumn: n + 1, gridRow: 1 }}>
            DESPUÉS
          </span>
          <div role="listitem" className={s.despues} style={{ gridColumn: n + 1, gridRow: 2 }}>
            {tira.despues ? (
              <>
                <b>+{cuenta(tira.despues.cantidad)}</b>
                <small>hasta {tira.despues.hasta}</small>
              </>
            ) : (
              <small>Nada más programado</small>
            )}
          </div>
        </div>
      </div>
    </V4Card>
  );
}
