'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { partirTitulo } from '@/lib/inicio/datos';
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
/** El nombre sin la gira ni la sede: en la casilla del día solo cabe eso. */
const nombreCorto = (titulo: string) => {
  const t = partirTitulo(titulo);
  return [t.primero, t.grande].filter(Boolean).join(' ');
};

const claveDe = (mes: string, dia: number) => `${mes}-${String(dia).padStart(2, '0')}`;

function fechaLarga(clave: string): string {
  const p = partesFecha(new Date(`${clave}T18:00:00Z`));
  return `${p.diaSemLargo} ${p.dia} de ${p.mesLargo.toLocaleLowerCase('es-MX')}`;
}

const mesCorto = (clave: string) =>
  partesFecha(new Date(`${clave}T18:00:00Z`))
    .mesLargo.slice(0, 3)
    .toLocaleLowerCase('es-MX');

/** El primer día con funciones de un mes, de hoy en adelante. */
function primerDia(porDia: Record<string, DiaCalendario>, mes: string, hoy: string): string {
  const dias = Object.keys(porDia)
    .filter((k) => k.startsWith(mes) && k >= hoy && porDia[k]!.total)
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
  const [pedidos, setPedidos] = useState<string[]>(() => [
    ...new Set([
      datos.meses[0]?.clave ?? '',
      ...Object.keys(datos.porDia).map((k) => k.slice(0, 7)),
    ]),
  ]);
  const [fallo, setFallo] = useState(false);
  /** El día que tocó la persona; sin tocar ninguno, el primero de la hoja que tenga funciones. */
  const [tocado, setTocado] = useState<string | null>(null);
  const [todos, setTodos] = useState(false);
  const mes = datos.meses[indice]!;
  // La hoja de este mes empieza en la semana de la primera función: las que ya pasaron no se dibujan.
  const abre = primerDia(porDia, mes.clave, datos.hoy);
  const idas = datos.hoy.startsWith(mes.clave)
    ? Math.floor((mes.huecos + Number((abre > datos.hoy ? abre : datos.hoy).slice(8)) - 1) / 7) * 7
    : 0;
  // A fin de mes quedarían uno o dos renglones: sigue el mes que viene, completo, porque el título lo anuncia.
  const sigue = datos.meses[indice + 1];
  const extra = sigue && mes.huecos + mes.dias - idas <= 14 ? sigue.dias : 0;
  // Con los dos meses en la hoja, «siguiente» salta al tercero.
  const paso = extra ? 2 : 1;
  const pedir = [mes.clave, ...(extra && sigue ? [sigue.clave] : [])].find(
    (m) => datos.remoto && !pedidos.includes(m)
  );
  const falta = pedir === mes.clave;

  // Los meses siguientes se piden al llegar a ellos.
  useEffect(() => {
    if (!pedir) return;
    let vigente = true;
    const q = new URLSearchParams({ month: pedir, ...(ciudad ? { city: ciudad } : {}) });
    api<DiaApi[]>(`/discovery/calendar?${q}`)
      .then((r) => {
        if (!vigente) return;
        const nuevos = diasDeApi(r);
        setFallo(false);
        setPorDia((antes) => ({ ...antes, ...nuevos }));
        setPedidos((antes) => [...antes, pedir]);
      })
      .catch(() => {
        if (!vigente) return;
        // Si solo faltó el mes que completa la hoja, el mes elegido se sigue viendo.
        if (pedir === mes.clave) setFallo(true);
        else setPedidos((antes) => [...antes, pedir]);
      });
    return () => {
      vigente = false;
    };
  }, [pedir, mes.clave, ciudad]);

  const cambiar = (d: number) => {
    const i = Math.max(0, Math.min(datos.meses.length - 1, indice + d));
    setIndice(i);
    setTodos(false);
    setFallo(false);
    setTocado(null);
  };

  const dias = [
    ...Array.from({ length: mes.dias }, (_, i) => claveDe(mes.clave, i + 1)),
    ...Array.from({ length: extra }, (_, i) => claveDe(sigue!.clave, i + 1)),
  ];
  const dia = tocado ?? dias.find((k) => k >= datos.hoy && porDia[k]?.total) ?? null;
  const elegido = dia ? porDia[dia] : undefined;
  const lista = elegido?.eventos ?? [];
  const visibles = lista.slice(0, todos ? lista.length : CUANTOS);
  const vistos = new Set(lista.map((e) => e.titulo));
  const ultimo = dias[dias.length - 1]!;
  const siguientes: { clave: string; e: FilaCalendario }[] = [];
  for (const clave of Object.keys(porDia)
    .filter((k) => dia && k > dia && k <= ultimo)
    .sort()) {
    for (const e of porDia[clave]!.eventos) {
      if (siguientes.length >= Math.max(0, CUANTOS - visibles.length)) break;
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
            <strong aria-live="polite">
              {extra && sigue
                ? `${mes.clave.slice(0, 4) === sigue.clave.slice(0, 4) ? mes.nombre.split(' ')[0] : mes.nombre} y ${sigue.nombre.toLocaleLowerCase('es-MX')}`
                : mes.nombre}
            </strong>
            <button
              type="button"
              aria-label="Mes siguiente"
              disabled={indice + paso > datos.meses.length - 1}
              onClick={() => cambiar(paso)}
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
              {dias.map((k, i) => {
                const n = Number(k.slice(8));
                const info = k >= datos.hoy ? porDia[k] : undefined;
                return (
                  <button
                    key={k}
                    type="button"
                    data-ida={mes.huecos + i < idas ? '' : undefined}
                    aria-pressed={k === dia}
                    data-hoy={k === datos.hoy ? '' : undefined}
                    disabled={!info?.total}
                    aria-label={`${n} ${info?.total ?? 0} ${info?.total === 1 ? 'evento' : 'eventos'}, ${fechaLarga(k)}`}
                    onClick={() => {
                      setTocado(k);
                      setTodos(false);
                    }}
                  >
                    <b>
                      {n}
                      {n === 1 && i > 0 ? <small> {mesCorto(k)}</small> : null}
                      {k === datos.hoy ? <small> Hoy</small> : null}
                    </b>{' '}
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
                          {info.total === 1 && info.eventos[0] ? (
                            <span>{nombreCorto(info.eventos[0].titulo)}</span>
                          ) : (
                            <em>
                              {info.total} {info.total === 1 ? 'evento' : 'eventos'}
                            </em>
                          )}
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
            <h3>{dia ? fechaLarga(dia) : mes.nombre}</h3>
            {fallo ? (
              <p className="cargando-dia">
                No pudimos cargar este mes. Cambia de mes para reintentar.
              </p>
            ) : falta ? (
              <p className="cargando-dia">Cargando el mes…</p>
            ) : (
              <>
                {dia ? (
                  <p>
                    {total} {total === 1 ? 'función' : 'funciones'}
                  </p>
                ) : null}
                <ul>
                  {visibles.length ? (
                    visibles.map((e) => (
                      <li key={e.id}>
                        <Fila e={e} />
                      </li>
                    ))
                  ) : (
                    <li>
                      <p style={{ padding: '1rem 0' }}>
                        {dia
                          ? 'Sin funciones este día.'
                          : 'Este mes no tiene funciones. Mira el que sigue.'}
                      </p>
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
                    <h4 className="tit">Los días que siguen</h4>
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
                              <span className="h">
                                <small>desde</small> {precioCorto(e.precio, e.moneda)}
                              </span>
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
