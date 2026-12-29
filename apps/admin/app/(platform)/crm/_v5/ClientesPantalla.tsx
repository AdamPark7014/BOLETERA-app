'use client';

import Link from 'next/link';
import { Fragment, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  V4Button,
  V4Icon,
  V4Link,
  V4Meter,
  V4Segmented,
  V4State,
  V4Tag,
  type V4Tone,
} from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { orderStatusMeta } from '../../orders/_ui/orderModel';
import { DEVUELTA } from '../../orders/_v4/ordenes';
import { leerPagina, type Fila } from '../../orders/_v4/ordenes';
import { BarrasDia } from '../../reports/_v4/BarrasDia';
import { pesos, pesosDeCentavos, centavos } from '../../_listas/dinero';
import { claveDiaMx, haceCuanto } from '../../_listas/fechas';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { ListaFiltro } from '../../_listas/ListaFiltro';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import {
  Buscador,
  Cifra,
  Cifras,
  Franja,
  FranjaCelda,
  Persona,
  Tarjeta,
  panel,
  useRetraso,
} from '../../_listas/Panel';
import { leerVentaPorDia, prepararBarras, type VentaPorDia } from '../../_listas/serie';
import {
  CANAL,
  ORDEN_SEGMENTOS,
  PERIODOS_CLIENTES,
  SEGMENTOS,
  canalesTexto,
  haceTiempo,
  leerCartera,
  leerFicha,
  leerResumen,
  tareasDe,
  type ClaveSegmento,
  type Cliente,
  type FichaCliente,
  type PeriodoClientes,
  type ResumenClientes,
} from './clientes';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import s from './clientes.module.scss';

const PAGINA = 25;

type Datos = {
  resumen: ResumenClientes;
  diario: VentaPorDia | null;
  actividad: Fila[] | null;
};

function fallo(causa: unknown): string {
  return causa instanceof ApiError
    ? causa.userMessage
    : 'No se pudo completar. Revisa la conexión.';
}

export function ClientesPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  const permiso = hasCapability(sesion.role, 'marketing.manage');
  const [dias, setDias] = useState<PeriodoClientes>(30);
  const [segmento, setSegmento] = useState<ClaveSegmento | ''>('');

  const { datos, error, cargando, reintentar } = useCarga<Datos>(
    sesion,
    permiso,
    async (token) => {
      const resumen = leerResumen(
        await adminApi<unknown>(`/admin/customers/overview?days=${dias}`, token)
      );
      if (!resumen) throw new Error('El resumen de clientes llegó incompleto.');
      const [diarioRes, ordenesRes] = await Promise.allSettled([
        adminApi<unknown>(`/admin/reports/sales-daily?days=${dias === 365 ? 90 : dias}`, token),
        adminApi<unknown>('/admin/orders?limit=6', token),
      ]);
      return {
        resumen,
        diario: diarioRes.status === 'fulfilled' ? leerVentaPorDia(diarioRes.value) : null,
        actividad: ordenesRes.status === 'fulfilled' ? leerPagina(ordenesRes.value).filas : null,
      };
    },
    [dias]
  );

  return (
    <Pantalla
      etiqueta="Clientes"
      titulo="Clientes"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <Contenido
          datos={datos}
          dias={dias}
          onDias={setDias}
          segmento={segmento}
          onSegmento={setSegmento}
          onActualizar={reintentar}
          token={sesion.token ?? ''}
        />
      ) : null}
    </Pantalla>
  );
}

/** Un correo que no cabe se parte antes de la arroba, no a media palabra. */
function Correo({ texto }: { texto: string }) {
  const arroba = texto.lastIndexOf('@');
  if (arroba < 1) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, arroba)}
      <wbr />
      {texto.slice(arroba)}
    </>
  );
}

function Contenido({
  datos,
  dias,
  onDias,
  segmento,
  onSegmento,
  onActualizar,
  token,
}: {
  datos: Datos;
  dias: PeriodoClientes;
  onDias: (d: PeriodoClientes) => void;
  segmento: ClaveSegmento | '';
  onSegmento: (s: ClaveSegmento | '') => void;
  onActualizar: () => void;
  token: string;
}) {
  const { resumen } = datos;
  // Panel nuevo: solo clientes. La venta por día y las últimas órdenes ya están en Ventas y Reportes.
  const nuevo = usePanelNuevo();
  const barras = useMemo(
    () => (datos.diario ? prepararBarras(datos.diario, claveDiaMx(new Date()) ?? '') : null),
    [datos.diario]
  );
  const tareas = tareasDe(resumen).filter((t) => !nuevo || t.prioridad !== 'baja');
  const maximo = Math.max(1, ...resumen.segmentos.map((x) => x.cantidad));
  const periodoTexto = PERIODOS_CLIENTES.find((p) => p.valor === dias)?.etiqueta ?? `${dias} días`;
  const sinClientes = resumen.clientes === 0;

  function irACartera(clave: ClaveSegmento | '') {
    onSegmento(clave);
    document.getElementById('cartera')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function elegirSegmento(clave: ClaveSegmento) {
    onSegmento(segmento === clave ? '' : clave);
    document.getElementById('cartera')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const queHacer = (
    <Tarjeta titulo={nuevo ? undefined : 'Qué hacer'} etiqueta="Qué hacer" plana>
      {tareas.length === 0 ? (
        <V4State icon="check-circle" title="Nada urgente por ahora">
          Cuando haya clientes por reactivar o con riesgo, aparecerán aquí.
        </V4State>
      ) : (
        <ul className={s.tareas}>
          {tareas.map((t) => (
            <li key={t.clave} className={s.tarea}>
              <V4Tag
                tone={t.prioridad === 'alta' ? 'bad' : t.prioridad === 'media' ? 'warn' : 'neutral'}
              >
                Prioridad {t.prioridad}
              </V4Tag>
              <strong>{t.titulo}</strong>
              <p>{t.frase}</p>
              {t.segmento ? (
                <button
                  type="button"
                  className={panel.accionTexto}
                  onClick={() => elegirSegmento(t.segmento!)}
                >
                  Ver en la cartera
                </button>
              ) : t.clave === 'espera' ? (
                <Link href="/waitlist" className={`${panel.accionTexto} ${s.soloUnico}`}>
                  Ver la lista de espera
                </Link>
              ) : t.clave === 'riesgo' ? (
                <button
                  type="button"
                  className={`${panel.accionTexto} ${s.soloUnico}`}
                  onClick={() => irACartera('lapsing')}
                >
                  Ver en la cartera
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
  const mejores = (
    <Tarjeta titulo={nuevo ? 'Los que más gastan' : 'Los que más compran'} plana>
      <ul className={s.personas}>
        {resumen.mejores.map((c) => (
          <li key={c.email} className={s.personaFila}>
            <Persona
              nombre={c.nombre}
              apoyo={`${c.ordenes.toLocaleString('es-MX')} ${c.ordenes === 1 ? 'orden' : 'órdenes'} · ${nuevo ? haceTiempo(c.ultima) : SEGMENTOS[c.segmento].nombre}`}
            />
            <span className={s.importe}>{pesos(c.gasto)}</span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );

  return (
    <div className={panel.pila}>
      <ListaCabecera
        titulo="Clientes"
        subtitulo={dias === 365 ? 'Últimos 12 meses' : `Últimos ${dias} días`}
      >
        <V4Segmented
          className={s.periodo}
          label="Periodo"
          value={String(dias)}
          options={PERIODOS_CLIENTES.map((p) => ({ value: String(p.valor), label: p.etiqueta }))}
          onChange={(v) => onDias(Number(v) as PeriodoClientes)}
        />
        <V4Button variant="ghost" onClick={onActualizar}>
          <V4Icon name="arrows-clockwise" size={18} />
          <span className={s.actualizar}>Actualizar</span>
        </V4Button>
      </ListaCabecera>

      <Cifras
        columnas={4}
        parejas
        etiqueta="Cifras de clientes"
        pie={
          nuevo ? undefined : (
            <Franja columnas={3}>
              <FranjaCelda
                etiqueta="Frecuentes"
                valor={resumen.frecuentes.toLocaleString('es-MX')}
              />
              <FranjaCelda
                etiqueta="Órdenes completadas"
                valor={resumen.ordenes.toLocaleString('es-MX')}
              />
              <FranjaCelda etiqueta="Gasto total" valor={pesos(resumen.gasto)} />
            </Franja>
          )
        }
      >
        <Cifra
          etiqueta="Clientes"
          valor={resumen.clientes.toLocaleString('es-MX')}
          nota={`${resumen.activos.toLocaleString('es-MX')} activos en el periodo`}
          onAbrir={() => irACartera('')}
        />
        <Cifra
          etiqueta="Gasto promedio"
          valor={pesos(resumen.gastoPromedio)}
          nota={
            nuevo && resumen.ordenesDeMostrador > 0
              ? 'por cliente activo, sin contar taquilla'
              : 'por cliente activo'
          }
          href="/orders"
        />
        <Cifra
          etiqueta="Vuelven a comprar"
          valor={`${resumen.vuelven.toLocaleString('es-MX', { maximumFractionDigits: 1 })} %`}
          nota="de los activos ya habían comprado"
          onAbrir={() => irACartera('repeat')}
        />
        <Cifra
          etiqueta="Podrían no volver"
          valor={resumen.podrianNoVolver.toLocaleString('es-MX')}
          nota="compraban seguido y se enfriaron"
          aviso={resumen.podrianNoVolver > 0}
          onAbrir={() => irACartera('lapsing')}
        />
      </Cifras>
      {resumen.ordenesDeMostrador > 0 && !nuevo ? (
        <p className={panel.nota}>
          {resumen.ordenesDeMostrador.toLocaleString('es-MX')} de las órdenes del periodo son ventas
          de mostrador sin correo: cuentan en las ventas, no como clientes.
        </p>
      ) : null}
      {resumen.truncado ? (
        <p className={panel.aviso}>
          Hay más compradores de los que se pueden agrupar de una vez; las cifras de clientes son de
          los 100,000 más recientes.
        </p>
      ) : null}

      {sinClientes ? (
        <Tarjeta>
          <V4State icon="users" title="Todavía no hay clientes">
            Cuando alguien compre con su correo, aparecerá aquí con su historial.
          </V4State>
        </Tarjeta>
      ) : nuevo ? (
        <div className={s.clientes}>
          {tareas.length ? <div className={s.primero}>{queHacer}</div> : null}
          <Cartera
            token={token}
            segmento={segmento}
            onSegmento={onSegmento}
            porPagina={10}
            segmentos={resumen}
          />
          <div className={s.lado}>{mejores}</div>
        </div>
      ) : (
        <>
          <div className={panel.dos}>
            <Tarjeta titulo="Segmentos" nota="Elige uno para filtrar la cartera" plana>
              <ul className={s.segmentos}>
                {ORDEN_SEGMENTOS.map((clave) => {
                  const fila = resumen.segmentos.find((x) => x.clave === clave);
                  const info = SEGMENTOS[clave];
                  return (
                    <li key={clave}>
                      <button
                        type="button"
                        className={s.segmento}
                        aria-pressed={segmento === clave}
                        onClick={() => elegirSegmento(clave)}
                      >
                        <span className={s.segmentoNombre}>
                          <strong>{info.nombre}</strong>
                          <span>{info.frase}</span>
                        </span>
                        <V4Meter
                          className={s.barra}
                          value={((fila?.cantidad ?? 0) / maximo) * 100}
                          tone={clave === 'repeat' ? 'gold' : 'ink'}
                          label={`${info.nombre}: ${fila?.cantidad ?? 0}`}
                        />
                        <span className={s.cuenta}>
                          {(fila?.cantidad ?? 0).toLocaleString('es-MX')}
                        </span>
                        <span className={s.monto}>{pesos(fila?.monto ?? 0)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Tarjeta>
            {queHacer}
          </div>

          <div className={`${panel.par} ${resumen.enRiesgo.length === 0 ? s.sinRiesgo : ''}`}>
            <Tarjeta titulo="Podrían no volver" plana>
              {resumen.enRiesgo.length === 0 ? (
                <V4State icon="heart" title="Nadie en riesgo">
                  Aquí salen quienes compraban seguido y llevan de 3 a 6 meses sin comprar.
                </V4State>
              ) : (
                <ul className={s.personas}>
                  {resumen.enRiesgo.map((c) => (
                    <li key={c.email} className={s.personaFila}>
                      <Persona
                        nombre={c.nombre}
                        apoyo={`${haceTiempo(c.ultima)} · ${pesos(c.gasto)}`}
                      />
                      <V4Tag tone={c.riesgo === 'high' ? 'bad' : 'warn'}>
                        {c.riesgo === 'high' ? 'Alto' : 'Medio'}
                      </V4Tag>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
            {mejores}
          </div>

          <Cartera token={token} segmento={segmento} onSegmento={onSegmento} porPagina={PAGINA} />
        </>
      )}

      {nuevo ? null : (
        <div className={panel.dos}>
          <Tarjeta
            titulo="Ventas por día"
            nota={`${resumen.ordenes.toLocaleString('es-MX')} órdenes en ${periodoTexto}`}
            plana
          >
            {barras && datos.diario ? (
              <div className={s.grafica}>
                <BarrasDia
                  datos={barras}
                  etiqueta={`Venta de los últimos ${dias === 365 ? 90 : dias} días`}
                  total={pesosDeCentavos(centavos(datos.diario.totals.amount))}
                />
              </div>
            ) : (
              <V4State icon="receipt" title="La gráfica no cargó">
                Pulsa Actualizar para intentarlo de nuevo.
              </V4State>
            )}
            <dl className={s.demanda}>
              <div>
                <dt>En lista de espera</dt>
                <dd>{resumen.listaDeEspera.toLocaleString('es-MX')}</dd>
              </div>
              <div>
                <dt>Órdenes del periodo</dt>
                <dd>{resumen.ordenes.toLocaleString('es-MX')}</dd>
              </div>
              <div>
                <dt>Ingreso del periodo</dt>
                <dd>{pesos(resumen.gasto)}</dd>
              </div>
            </dl>
          </Tarjeta>
          <Tarjeta
            titulo="Actividad reciente"
            accion={
              <V4Link as={Link} href="/orders">
                Ver órdenes
              </V4Link>
            }
            plana
          >
            {datos.actividad && datos.actividad.length > 0 ? (
              <ul className={s.actividad}>
                {datos.actividad.map((o) => {
                  const estado = (
                    o.devolucion ? DEVUELTA : orderStatusMeta(o.status)
                  ).label.toLowerCase();
                  return (
                    <li key={o.id} className={s.actividadFila}>
                      <strong>
                        {o.buyerName ?? o.buyerEmail ?? 'Comprador sin nombre'} compró · {estado}
                      </strong>
                      <span>
                        {o.eventTitle} · {haceCuanto(o.createdAt)} · {pesos(o.total)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <V4State icon="receipt" title="Sin actividad que mostrar">
                Las últimas órdenes aparecerán aquí.
              </V4State>
            )}
          </Tarjeta>
        </div>
      )}

      <p className={s.enlaceAvanzado}>
        <V4Link as={Link} href="/crm/avanzado">
          Análisis avanzado
        </V4Link>
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ cartera

function Cartera({
  token,
  segmento,
  onSegmento,
  porPagina,
  segmentos,
}: {
  token: string;
  segmento: ClaveSegmento | '';
  onSegmento: (s: ClaveSegmento | '') => void;
  porPagina: number;
  /** Panel nuevo: los segmentos con gente van como filtro, con su cuenta, sobre la lista. */
  segmentos?: ResumenClientes;
}) {
  const [busqueda, setBusqueda] = useState('');
  const q = useRetraso(busqueda.trim(), 300);
  const [canal, setCanal] = useState('');
  const [pagina, setPagina] = useState(1);
  const [filas, setFilas] = useState<Cliente[]>([]);
  const [total, setTotal] = useState(0);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [intento, setIntento] = useState(0);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [fichas, setFichas] = useState<Record<string, FichaCliente | 'error' | 'cargando'>>({});

  // Un filtro nuevo vuelve a la primera página.
  useEffect(() => setPagina(1), [q, segmento, canal]);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    const p = new URLSearchParams({ page: String(pagina), limit: String(porPagina) });
    if (q) p.set('search', q);
    if (segmento) p.set('segment', segmento);
    if (canal) p.set('channel', canal);
    adminApi<unknown>(`/admin/customers?${p.toString()}`, token)
      .then((raw) => {
        if (!vivo) return;
        const c = leerCartera(raw);
        if (!c) throw new Error('La cartera llegó incompleta.');
        setFilas((previas) => (pagina === 1 ? c.filas : [...previas, ...c.filas]));
        setTotal(c.total);
        setHayMas(c.hayMas);
      })
      .catch((causa: unknown) => {
        if (vivo) setError(causa);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, q, segmento, canal, pagina, intento, porPagina]);

  const abrir = useCallback(
    (c: Cliente) => {
      const nuevo = abierto === c.email ? null : c.email;
      setAbierto(nuevo);
      if (!nuevo || fichas[c.email]) return;
      setFichas((f) => ({ ...f, [c.email]: 'cargando' }));
      adminApi<unknown>(`/admin/customers/detail?email=${encodeURIComponent(c.email)}`, token)
        .then((raw) => {
          const ficha = leerFicha(raw);
          setFichas((f) => ({ ...f, [c.email]: ficha ?? 'error' }));
        })
        .catch(() => setFichas((f) => ({ ...f, [c.email]: 'error' })));
    },
    [abierto, fichas, token]
  );

  const filtrando = Boolean(q || segmento || canal);
  const opcionesCanal = [
    { value: '', label: 'Todos los canales' },
    ...Object.entries(CANAL).map(([value, label]) => ({ value, label })),
  ];

  return (
    <Tarjeta
      titulo={segmentos ? 'Todos los clientes' : 'Cartera'}
      nota={
        cargando && filas.length === 0
          ? 'Cargando…'
          : `${filas.length.toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')}`
      }
      plana
      id="cartera"
    >
      <div className={panel.barra}>
        <Buscador
          valor={busqueda}
          onChange={setBusqueda}
          etiqueta="Buscar clientes por nombre o correo"
          placeholder="Cliente o correo"
        />
        <ListaFiltro
          etiqueta="Canal"
          icono="storefront"
          valor={canal}
          opciones={opcionesCanal}
          onChange={setCanal}
        />
        {segmentos ? (
          <div className={s.filtros} role="group" aria-label="Segmento">
            <button type="button" aria-pressed={!segmento} onClick={() => onSegmento('')}>
              Todos <b>{segmentos.clientes.toLocaleString('es-MX')}</b>
            </button>
            {segmentos.segmentos
              .filter((x) => x.cantidad > 0 || x.clave === segmento)
              .sort((a, b) => ORDEN_SEGMENTOS.indexOf(a.clave) - ORDEN_SEGMENTOS.indexOf(b.clave))
              .map((x) => (
                <button
                  key={x.clave}
                  type="button"
                  aria-pressed={segmento === x.clave}
                  title={SEGMENTOS[x.clave].frase}
                  onClick={() => onSegmento(segmento === x.clave ? '' : x.clave)}
                >
                  {SEGMENTOS[x.clave].nombre} <b>{x.cantidad.toLocaleString('es-MX')}</b>
                </button>
              ))}
          </div>
        ) : segmento ? (
          <span className={s.activo}>
            <V4Tag tone={SEGMENTOS[segmento].tono as V4Tone}>{SEGMENTOS[segmento].nombre}</V4Tag>
            <button type="button" className={s.limpiar} onClick={() => onSegmento('')}>
              Quitar filtro
            </button>
          </span>
        ) : null}
      </div>

      {error ? (
        <V4State
          kind="error"
          title="No pudimos cargar la cartera"
          action={
            <V4Button variant="primary" onClick={() => setIntento((n) => n + 1)}>
              Reintentar
            </V4Button>
          }
        >
          {fallo(error)}
        </V4State>
      ) : filas.length === 0 && !cargando ? (
        <V4State
          icon="users"
          title={filtrando ? 'Nadie coincide con esos filtros' : 'Sin clientes'}
        >
          {filtrando
            ? 'Prueba con otro nombre, otro segmento u otro canal.'
            : 'Aún no hay compradores con correo.'}
        </V4State>
      ) : (
        <>
          <table className={panel.tabla} aria-busy={cargando}>
            <thead>
              <tr>
                <th scope="col">Cliente</th>
                <th scope="col">Segmento</th>
                <th scope="col" className={panel.num}>
                  Órdenes
                </th>
                <th scope="col">Última compra</th>
                <th scope="col" className={panel.num}>
                  Gasto
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((c) => {
                const ficha = fichas[c.email];
                const abierta = abierto === c.email;
                return (
                  <Fragment key={c.email}>
                    <tr className={s.fila} onClick={() => abrir(c)}>
                      <td className={s.celdaCliente}>
                        <button
                          type="button"
                          className={s.celdaBoton}
                          aria-expanded={abierta}
                          onClick={(e) => {
                            e.stopPropagation();
                            abrir(c);
                          }}
                        >
                          <Persona
                            // «Taquilla» es lo que se guarda cuando el cajero no pidió el nombre: no es una persona.
                            nombre={
                              segmentos && c.nombre === 'Taquilla'
                                ? c.email.split('@')[0]!
                                : c.nombre
                            }
                            apoyo={<Correo texto={c.email} />}
                            size={32}
                          />
                        </button>
                      </td>
                      <td className={s.celdaMeta}>
                        <V4Tag tone={SEGMENTOS[c.segmento].tono as V4Tone}>
                          {SEGMENTOS[c.segmento].nombre}
                        </V4Tag>
                      </td>
                      <td className={`${panel.num} ${s.celdaMeta}`} data-etiqueta="Órdenes">
                        {c.ordenes.toLocaleString('es-MX')}
                      </td>
                      <td className={s.celdaMeta}>{haceTiempo(c.ultima)}</td>
                      <td className={`${panel.num} ${panel.fuerte} ${s.celdaGasto}`}>
                        {pesos(c.gasto)}
                      </td>
                    </tr>
                    {abierta ? (
                      <tr className={panel.detalle}>
                        <td colSpan={5}>
                          <div className={panel.detalleCuerpo}>
                            <dl className={panel.datos}>
                              <div>
                                <dt>Correo</dt>
                                <dd>{c.email}</dd>
                              </div>
                              <div>
                                <dt>Teléfono</dt>
                                <dd>{c.telefono ?? '—'}</dd>
                              </div>
                              <div>
                                <dt>Órdenes completadas</dt>
                                <dd>
                                  {ficha && typeof ficha === 'object'
                                    ? `${ficha.ordenesCompletadas} de ${ficha.ordenesTotales}`
                                    : ficha === 'error'
                                      ? '—'
                                      : 'Cargando…'}
                                </dd>
                              </div>
                              <div>
                                <dt>Evento favorito</dt>
                                <dd>
                                  {ficha && typeof ficha === 'object'
                                    ? (ficha.eventoFavorito ?? '—')
                                    : ficha === 'error'
                                      ? '—'
                                      : 'Cargando…'}
                                </dd>
                              </div>
                              <div>
                                <dt>Primera compra</dt>
                                <dd>{haceTiempo(c.primera)}</dd>
                              </div>
                              <div>
                                <dt>Canales</dt>
                                <dd>{canalesTexto(c.canales)}</dd>
                              </div>
                              <div>
                                <dt>Gasto total</dt>
                                <dd>{pesos(c.gasto)}</dd>
                              </div>
                              {c.riesgo ? (
                                <div>
                                  <dt>Riesgo de no volver</dt>
                                  <dd>{c.riesgo === 'high' ? 'Alto' : 'Medio'}</dd>
                                </div>
                              ) : null}
                            </dl>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {hayMas ? (
            <div className={panel.pie}>
              <V4Button
                variant="secondary"
                disabled={cargando}
                onClick={() => setPagina((p) => p + 1)}
              >
                {cargando ? 'Cargando' : `Mostrar ${Math.min(porPagina, total - filas.length)} más`}
              </V4Button>
            </div>
          ) : null}
        </>
      )}
    </Tarjeta>
  );
}
