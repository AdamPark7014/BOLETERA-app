'use client';

import Link from 'next/link';
import { useState } from 'react';
import { partesFecha } from '@/lib/inicio/fechas';
import type { EventoVista, SemanaCerca } from '@/lib/tienda/grande';
import { Carril, Insignia, Marco, Precio, Seccion, fechaCorta } from './comunes';
import s from './grande.module.scss';

const MAXIMO = 8;

/** «Esta semana»: filtro de ciudad y de día, un destacado grande y la lista a un lado. */
export function Semana({ datos }: { datos: SemanaCerca }) {
  const [ciudad, setCiudad] = useState('');
  const [dia, setDia] = useState('');
  const lista = datos.eventos.filter(
    (e) => (!ciudad || e.ciudad === ciudad) && (!dia || e.fecha.dia === dia)
  );
  const [primero, ...resto] = lista;
  // Sin ubicación del aparato no se dice «cerca de ti»: la ciudad la nombra quien la elige.
  const titulo = ciudad ? `Esta semana en ${ciudad}` : 'Esta semana';

  return (
    <Seccion id="semana" titulo={titulo} ver={{ href: '/events', texto: 'Ver toda la cartelera' }}>
      {datos.ciudades.length >= 1 ? (
        <Carril etiqueta="Ciudad" className={s.chips}>
          {[{ nombre: '', cuenta: datos.eventos.length }, ...datos.ciudades].map((c) => (
            <li key={c.nombre || 'todas'}>
              <button
                type="button"
                className={s.chip}
                aria-pressed={ciudad === c.nombre}
                onClick={() => setCiudad(c.nombre)}
              >
                {c.nombre || 'Todas'}
              </button>
            </li>
          ))}
        </Carril>
      ) : null}
      {datos.dias.length >= 2 ? (
        <Carril etiqueta="Día" className={s.chips}>
          {[{ clave: '', etiqueta: 'Toda la semana' }, ...datos.dias].map((d) => (
            <li key={d.clave || 'todos'}>
              <button
                type="button"
                className={s.chip}
                aria-pressed={dia === d.clave}
                onClick={() => setDia(d.clave)}
              >
                {d.etiqueta}
              </button>
            </li>
          ))}
        </Carril>
      ) : null}
      {primero ? (
        <div className={s.semana}>
          <Estelar v={primero} />
          {resto.length ? (
            <ul className={s.filas}>
              {resto.slice(0, MAXIMO - 1).map((v) => (
                <li key={v.id}>
                  <FilaEvento v={v} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className={s.vacio} role="status">
          No hay eventos con ese filtro. Prueba con otro día o ciudad.
        </p>
      )}
    </Seccion>
  );
}

function Estelar({ v }: { v: EventoVista }) {
  const p = partesFecha(v.fecha.iso, v.fecha.zona);
  return (
    <Link href={v.href} className={s.estelar}>
      <Marco
        foto={v.foto}
        hue={v.tono.h}
        variante="web"
        sizes="(max-width: 760px) 100vw, 720px"
        legado={{ ancho: 1280, alto: 800 }}
        className={s.estelarPic}
        sinFoto={<Insignia iso={v.fecha.iso} zona={v.fecha.zona} />}
      />
      <span className={s.estelarTx}>
        <span className={s.kicker}>
          {p.diaSem} {p.dia} {p.mes} · {p.hora} h
        </span>
        <b>{v.titulo}</b>
        <span>{v.lugar}</span>
        <Precio precio={v.precio} moneda={v.moneda} agotado={v.agotado} />
      </span>
    </Link>
  );
}

function FilaEvento({ v }: { v: EventoVista }) {
  return (
    <Link href={v.href} className={s.fila}>
      <Marco
        foto={v.foto}
        hue={v.tono.h}
        variante="icon"
        sizes="72px"
        legado={{ ancho: 144, alto: 144 }}
        className={s.mini}
        sinFoto={<Insignia iso={v.fecha.iso} zona={v.fecha.zona} />}
      />
      <span className={s.filaTx}>
        <b>{v.titulo}</b>
        <span>
          {v.fecha.esHoy ? 'Hoy' : fechaCorta(v)} · {v.fecha.hora} h · {v.recinto || v.ciudad}
        </span>
      </span>
      <Precio precio={v.precio} moneda={v.moneda} agotado={v.agotado} />
    </Link>
  );
}
