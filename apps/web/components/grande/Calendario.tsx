'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import {
  diasDeApi,
  type DatosCalendario,
  type DiaApi,
  type DiaCalendario,
  type FilaCalendario,
} from '@/lib/tienda/portada';
import { Foto } from './Foto';
import { Chevron } from './iconos';
import { categoriaDe } from './nombres';
import { Nombre } from './comunes';

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const CUANTOS = 5;

const claveDe = (mes: string, dia: number) => `${mes}-${String(dia).padStart(2, '0')}`;

function fechaLarga(clave: string): string {
  const p = partesFecha(new Date(`${clave}T18:00:00Z`));
  return `${p.diaSemLargo} ${p.dia} de ${p.mesLargo.toLocaleLowerCase('es-MX')}`;
}

/** El primer día con funciones de un mes, de hoy en adelante. */
function primerDia(porDia: Record<string, DiaCalendario>, mes: string, hoy: string): string {
  const dias = Object.keys(porDia)
    .filter((k) => k.startsWith(mes) && k >= hoy)
    .sort();
  return dias[0] ?? `${mes}-01`;
}

function Fila({ e }: { e: FilaCalendario }) {
  return (
    <Link href={e.href} prefetch={false}>
      <Foto foto={e.foto} titulo={e.titulo} sizes="64px" ancho={140} />
      <div>
        <h4>
          <Nombre titulo={e.titulo} />
        </h4>
        <p>{e.lugar}</p>
      </div>
      <span className="h">
        {e.hora}
        {e.precio !== null ? <small>desde {precioCorto(e.precio, e.moneda)}</small> : null}
      </span>
    </Link>
  );
}

export function Calendario({
  datos,
  ciudad,
  categorias,
}: {
  datos: DatosCalendario;
  ciudad: string | null;
  categorias: string[];
}) {
  const [indice, setIndice] = useState(0);
  const [porDia, setPorDia] = useState(datos.porDia);
  const [pedidos, setPedidos] = useState<string[]>([datos.meses[0]?.clave ?? '']);
  const [fallo, setFallo] = useState(false);
  const [dia, setDia] = useState(() =>
    primerDia(datos.porDia, datos.meses[0]?.clave ?? '', datos.hoy)
  );
  const [todos, setTodos] = useState(false);
  const mes = datos.meses[indice]!;
  const falta = datos.remoto && !pedidos.includes(mes.clave);

  // Los meses siguientes se piden al llegar a ellos.
  useEffect(() => {
    if (!falta) return;
    let vigente = true;
    const q = new URLSearchParams({ month: mes.clave, ...(ciudad ? { city: ciudad } : {}) });
    api<DiaApi[]>(`/discovery/calendar?${q}`)
      .then((r) => {
        if (!vigente) return;
        const nuevos = diasDeApi(r);
        setFallo(false);
        setPorDia((antes) => ({ ...antes, ...nuevos }));
        setPedidos((antes) => [...antes, mes.clave]);
        setDia(primerDia(nuevos, mes.clave, datos.hoy));
      })
      .catch(() => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [falta, mes.clave, ciudad, datos.hoy]);

  const cambiar = (d: number) => {
    const i = Math.max(0, Math.min(datos.meses.length - 1, indice + d));
    setIndice(i);
    setTodos(false);
    setFallo(false);
    setDia(primerDia(porDia, datos.meses[i]!.clave, datos.hoy));
  };

  const elegido = porDia[dia];
  const lista = elegido?.eventos ?? [];
  const visibles = lista.slice(0, todos ? lista.length : CUANTOS);
  const vistos = new Set(lista.map((e) => e.titulo));
  // Las semanas de este mes que ya pasaron no se dibujan.
  const idas = datos.hoy.startsWith(mes.clave)
    ? Math.floor((mes.huecos + Number(datos.hoy.slice(8, 10)) - 1) / 7) * 7
    : 0;
  // Con dos semanas o menos a la vista, la lista de al lado se acorta: si no, deja un hueco bajo el mes.
  const tope = mes.huecos + mes.dias - idas <= 14 ? 3 : CUANTOS;
  const siguientes: { clave: string; e: FilaCalendario }[] = [];
  for (const clave of Object.keys(porDia)
    .filter((k) => k > dia && k.startsWith(mes.clave))
    .sort()) {
    for (const e of porDia[clave]!.eventos) {
      if (siguientes.length >= Math.max(0, tope - visibles.length)) break;
      if (vistos.has(e.titulo)) continue;
      vistos.add(e.titulo);
      siguientes.push({ clave, e });
    }
  }
  const total = elegido?.total ?? 0;

  return (
    <section className="marfil" id="calendario" aria-labelledby="calendario-t">
      <div className="w">
        <div className="sec-hd">
          <div>
            <h2 id="calendario-t">Calendario</h2>
            <p>Elige un día y mira qué hay {ciudad ? `en ${ciudad}` : 'en todo el país'}.</p>
          </div>
          <div className="mes-nav">
            <button
              type="button"
              aria-label="Mes anterior"
              disabled={indice === 0}
              onClick={() => cambiar(-1)}
            >
              <Chevron sentido={-1} />
            </button>
            <strong aria-live="polite">{mes.nombre}</strong>
            <button
              type="button"
              aria-label="Mes siguiente"
              disabled={indice === datos.meses.length - 1}
              onClick={() => cambiar(1)}
            >
              <Chevron sentido={1} />
            </button>
          </div>
        </div>
        <div className="cal">
          <div className="cal-izq">
            <div
              className={falta && !fallo ? 'cal-rej cargando' : 'cal-rej'}
              aria-busy={falta && !fallo}
            >
              {DIAS_SEMANA.map((d) => (
                <span key={d} className="dsem">
                  {d}
                </span>
              ))}
              {Array.from({ length: mes.huecos }, (_, i) => (
                <span key={`h${i}`} data-ida={i < idas ? '' : undefined} />
              ))}
              {Array.from({ length: mes.dias }, (_, i) => {
                const k = claveDe(mes.clave, i + 1);
                const info = k >= datos.hoy ? porDia[k] : undefined;
                return (
                  <button
                    key={k}
                    type="button"
                    data-ida={mes.huecos + i < idas ? '' : undefined}
                    aria-pressed={k === dia}
                    disabled={!info?.total}
                    aria-label={`${i + 1} ${info?.total ?? 0} ${info?.total === 1 ? 'evento' : 'eventos'}, ${fechaLarga(k)}`}
                    onClick={() => {
                      setDia(k);
                      setTodos(false);
                    }}
                  >
                    <b>{i + 1}</b>{' '}
                    {info?.total ? (
                      <>
                        <span className="pts">
                          {info.categorias.slice(0, 3).map((c) => (
                            <i key={c} className={`d-${categoriaDe(c).clase}`} />
                          ))}
                        </span>
                        <span className="noms">
                          <span className="cats-d">
                            {info.categorias.slice(0, 5).map((c) => (
                              <i key={c} className={`d-${categoriaDe(c).clase}`} />
                            ))}
                          </span>
                          <em>
                            {info.total} {info.total === 1 ? 'evento' : 'eventos'}
                          </em>
                        </span>
                      </>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <ul className="cal-leyenda" aria-label="Colores por categoría">
              {categorias.map((c) => (
                <li key={c}>
                  <i className={`d-${categoriaDe(c).clase}`} />
                  {categoriaDe(c).nombre}
                </li>
              ))}
            </ul>
          </div>
          <div className="cal-dia" aria-live="polite">
            <h3>{fechaLarga(dia)}</h3>
            {fallo ? (
              <p className="cargando-dia">
                No pudimos cargar este mes. Cambia de mes para reintentar.
              </p>
            ) : falta ? (
              <p className="cargando-dia">Cargando el mes…</p>
            ) : (
              <>
                <p>
                  {total} {total === 1 ? 'función' : 'funciones'}
                </p>
                <ul>
                  {visibles.length ? (
                    visibles.map((e) => (
                      <li key={e.id}>
                        <Fila e={e} />
                      </li>
                    ))
                  ) : (
                    <li>
                      <p style={{ padding: '1rem 0' }}>Sin funciones este día.</p>
                    </li>
                  )}
                </ul>
                {lista.length > visibles.length ? (
                  <div className="mas">
                    <button type="button" onClick={() => setTodos(true)}>
                      Ver las {lista.length} funciones
                    </button>
                  </div>
                ) : null}
                {siguientes.length ? (
                  <div className="cal-sig">
                    <h4 className="tit">Más adelante este mes</h4>
                    <ul>
                      {siguientes.map(({ clave, e }) => (
                        <li key={e.id}>
                          <Link href={e.href} prefetch={false}>
                            <Foto foto={e.foto} titulo={e.titulo} sizes="64px" ancho={140} />
                            <div>
                              <h4>
                                <Nombre titulo={e.titulo} />
                              </h4>
                              <p>
                                {fechaLarga(clave)} · {e.lugar}
                              </p>
                            </div>
                            {e.precio !== null ? (
                              <span className="h">{precioCorto(e.precio, e.moneda)}</span>
                            ) : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
