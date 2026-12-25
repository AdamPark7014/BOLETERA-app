'use client';

import Link from 'next/link';
import { useState } from 'react';
import { dinero } from '@/lib/inicio/fechas';
import type { Calendario as Datos } from '@/lib/tienda/grande';
import { Seccion } from './comunes';
import s from './grande.module.scss';

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const NOMBRES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const claveDe = (mes: string, dia: number) => `${mes}-${String(dia).padStart(2, '0')}`;

/** Calendario de los próximos meses: cada día con eventos dice cuántos y abre su lista. */
export function Calendario({ datos }: { datos: Datos }) {
  const [mes, setMes] = useState(0);
  const primerDia = () => Object.keys(datos.porDia).sort()[0] ?? '';
  const [elegido, setElegido] = useState(primerDia);
  const actual = datos.meses[mes]!;

  const irA = (i: number) => {
    setMes(i);
    const clave = datos.meses[i]!.clave;
    const conEventos = Object.keys(datos.porDia)
      .filter((k) => k.startsWith(clave))
      .sort()[0];
    if (conEventos) setElegido(conEventos);
  };

  const info = datos.porDia[elegido];
  const [a = 0, m = 1, d = 1] = elegido.split('-').map(Number);
  const tituloDia = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(a, m - 1, d, 12)));

  return (
    <Seccion
      id="calendario"
      titulo="Calendario"
      sub="Elige un día y mira qué hay."
      extra={
        <div className={s.meses}>
          <button
            type="button"
            className={s.redondo}
            aria-label="Mes anterior"
            disabled={mes === 0}
            onClick={() => irA(mes - 1)}
          >
            ‹
          </button>
          <p aria-live="polite">{actual.nombre}</p>
          <button
            type="button"
            className={s.redondo}
            aria-label="Mes siguiente"
            disabled={mes >= datos.meses.length - 1}
            onClick={() => irA(mes + 1)}
          >
            ›
          </button>
        </div>
      }
    >
      <div className={s.calendario}>
        <div className={s.rejilla}>
          {DIAS_SEMANA.map((n) => (
            <span key={n} className={s.diaSem} aria-hidden="true">
              {n}
            </span>
          ))}
          {Array.from({ length: actual.huecos }, (_, i) => (
            <span key={`h${i}`} aria-hidden="true" />
          ))}
          {Array.from({ length: actual.dias }, (_, i) => {
            const dia = i + 1;
            const clave = claveDe(actual.clave, dia);
            const hay = datos.porDia[clave];
            const semana = NOMBRES[(actual.huecos + i) % 7];
            if (!hay) {
              return (
                <span
                  key={clave}
                  className={s.diaVacio}
                  data-hoy={clave === datos.hoy || undefined}
                >
                  {dia}
                </span>
              );
            }
            return (
              <button
                key={clave}
                type="button"
                className={s.dia}
                aria-pressed={clave === elegido}
                data-hoy={clave === datos.hoy || undefined}
                aria-label={`${semana} ${dia}: ${hay.total} ${hay.total === 1 ? 'evento' : 'eventos'}`}
                onClick={() => setElegido(clave)}
              >
                {dia}
                <small aria-hidden="true">{hay.total}</small>
              </button>
            );
          })}
        </div>
        <div className={s.diaLista}>
          <h3 aria-live="polite">{tituloDia}</h3>
          {info ? (
            <ul>
              {info.eventos.map((e) => (
                <li key={e.id}>
                  <Link href={e.href} className={s.diaFila}>
                    <span>
                      <b>{e.titulo}</b>
                      <span>
                        {e.hora} h · {e.lugar}
                      </span>
                    </span>
                    <span className={e.agotado ? s.agotado : s.precio}>
                      {e.agotado ? 'Agotado' : e.precio !== null ? dinero(e.precio, e.moneda) : ''}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {info && info.total > info.eventos.length ? (
            <p className={s.sub}>Hay {info.total - info.eventos.length} más ese día.</p>
          ) : null}
        </div>
      </div>
    </Seccion>
  );
}
