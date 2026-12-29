'use client';

/**
 * «Eventos» del sistema único (dibujo su8-1-eventos y su8-11-eventos-vacio). Los datos y las reglas son los de la
 * lista de siempre (`events/_lista/eventos.ts`, `GET /admin/events` y el ritmo de venta del Tablero): pestañas y
 * página en la dirección (`?ver=`, `?pagina=`), filtros por recinto, ciudad y estado, búsqueda, calendario y las
 * mismas acciones por evento.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cabecera, Estado, Glifo } from '@boletera/ui/src/sistema';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useEventSalesPace } from '@/lib/queries/metrics';
import { useSession } from '@/lib/use-session';
import { diasPara, ritmoDe } from '@/lib/sistema-hoy';
import { WEB_URL } from '@/lib/web-url';
import { VistaTienda } from './VistaTienda';
import { EventoArte } from '../../(platform)/_listas/EventoArte';
import {
  POR_PAGINA,
  SIN_FILTROS,
  clasificar,
  coincide,
  distintos,
  estadoDe,
  leerEventos,
  leerPestana,
  ocupacion,
  paginaValida,
  pctTexto,
  rango,
  totalPaginas,
  type Evento,
  type FiltrosEvento,
  type Pestana,
} from '../../(platform)/events/_lista/eventos';
import { statusLabel } from '../../(platform)/events/_ticket/read';
import type { ContextoPanel } from './Armazon';
import { DiaArte } from './DiaArte';
import { cuandoEn, dinero } from './formatos';
import { glifoDeCategoria, matizDeCategoria } from './matiz';

const ENTERO = new Intl.NumberFormat('es-MX');

/** Los cancelados van en su propia pestaña: contarlos en «En venta» inflaba el número. */
type Ver = Pestana | 'cancelados';

type Pintado = {
  texto: string;
  tono: 'ok' | 'warn' | 'bad' | 'info' | '';
  esperado: number | null;
};

const TONO_ESTADO = { ok: 'ok', warn: 'warn', bad: 'bad', muted: '' } as const;
const TONO_RITMO = { gris: '', ok: 'ok', info: 'info', warn: 'warn', bad: 'bad' } as const;

export function Eventos({ panel }: { panel: ContextoPanel }) {
  const { role, token } = panel;
  const { organizationId } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const puedeCrear = hasCapability(role, 'events.manage');
  const puedeOrdenes = hasCapability(role, 'orders.view');
  const [filtros, setFiltros] = useState<FiltrosEvento>(SIN_FILTROS);
  const [acciones, setAcciones] = useState<Evento | null>(null);

  const eventos = useQuery({
    queryKey: ['sistema-eventos', organizationId],
    queryFn: async () => leerEventos(await adminApi<unknown>('/admin/events', token as string)),
    enabled: Boolean(token && organizationId),
    retry: false,
  });
  const ritmo = useEventSalesPace();
  const ritmoPorId = useMemo(
    () => new Map((ritmo.data?.events ?? []).map((f) => [f.eventId, f])),
    [ritmo.data]
  );
  // «Ahora» se fija al cargar: un evento no cambia de pestaña mientras se mira.
  const ahora = useMemo(() => Date.now(), [eventos.dataUpdatedAt]);

  const ver: Ver =
    params.get('ver') === 'cancelados' ? 'cancelados' : leerPestana(params.get('ver'));
  const clasif = useMemo<Record<Ver, Evento[]>>(() => {
    const todos = clasificar(eventos.data ?? [], ahora);
    const cancelado = (e: Evento) => e.estado === 'CANCELLED';
    return {
      ...todos,
      proximos: todos.proximos.filter((e) => !cancelado(e)),
      pasados: todos.pasados.filter((e) => !cancelado(e)),
      cancelados: [...todos.proximos, ...todos.pasados].filter(cancelado),
    };
  }, [eventos.data, ahora]);

  const pintar = (e: Evento, pestana: Ver): Pintado => {
    const est = estadoDe(e, {
      pestana: pestana === 'cancelados' ? 'pasados' : pestana,
      ahora,
      etiqueta: statusLabel,
    });
    if (est.clave === 'en-venta') {
      const r = ritmoDe(
        ritmoPorId.get(e.id),
        true,
        { vendidos: e.vendidas, empieza: e.empieza },
        ahora
      );
      return { texto: r.texto, tono: TONO_RITMO[r.tono], esperado: r.esperado };
    }
    return { texto: est.palabra, tono: TONO_ESTADO[est.tono], esperado: null };
  };

  const pasa = (e: Evento, p: Ver) =>
    coincide(e, filtros, pintar(e, p).texto) &&
    (p !== ver || !filtros.estado || pintar(e, p).texto === filtros.estado);
  const enPestana = (p: Ver) => clasif[p].filter((e) => pasa(e, p));
  const lista = enPestana(ver);
  // Una segunda página para tres renglones solo cuesta un toque: si sobran pocos, caben en la primera.
  const tam = lista.length <= POR_PAGINA * 1.5 ? Math.max(lista.length, POR_PAGINA) : POR_PAGINA;
  const paginas = totalPaginas(lista.length, tam);
  const pagina = paginaValida(params.get('pagina'), lista.length, tam);
  const { desde, hasta } = rango(pagina, lista.length, tam);
  const visibles = lista.slice((pagina - 1) * tam, pagina * tam);

  const recintos = distintos((eventos.data ?? []).map((e) => e.recinto));
  const ciudades = distintos((eventos.data ?? []).map((e) => e.ciudad));
  const estados = distintos(clasif[ver].map((e) => pintar(e, ver).texto));
  const filtrando = Boolean(
    filtros.recinto || filtros.ciudad || filtros.estado || filtros.q.trim()
  );

  const href = (p: Ver, pag?: number) => {
    const q = new URLSearchParams();
    if (p !== 'proximos') q.set('ver', p);
    if (pag && pag > 1) q.set('pagina', String(pag));
    const texto = q.toString();
    return texto ? `/events?${texto}` : '/events';
  };
  const filtrar = (cambio: Partial<FiltrosEvento>) => {
    setFiltros((f) => ({ ...f, ...cambio }));
    if (params.get('pagina')) router.replace(href(ver), { scroll: false });
  };

  const borrador = clasif.borradores.find((e) => Date.parse(e.empieza) >= ahora);
  // Una función de hoy o mañana sin un solo boleto va antes que cualquier borrador.
  const sinVender = clasif.proximos.filter(
    (e) => e.vendidas <= 0 && diasPara(e.empieza, ahora) <= 1
  );
  // Lo que urge vender esta semana también va antes que un borrador para más adelante.
  const urge = clasif.proximos.find(
    (e) => diasPara(e.empieza, ahora) <= 7 && pintar(e, 'proximos').texto === 'Urge vender'
  );
  const esperadoUrge = urge ? pintar(urge, 'proximos').esperado : null;
  const antesBorrador =
    borrador && urge ? Date.parse(borrador.empieza) < Date.parse(urge.empieza) : Boolean(borrador);
  const enVenta = clasif.proximos.length;
  const nBorradores = clasif.borradores.length;
  const sub = eventos.data
    ? `${enVenta} en venta · ${nBorradores} ${nBorradores === 1 ? 'borrador' : 'borradores'}`
    : undefined;

  const crear = puedeCrear ? (
    <Link href="/events/new" className="btn lin" aria-label="Crear evento">
      <Glifo nombre="plus" peso="bold" tam={20} />
      Crear
    </Link>
  ) : null;

  return (
    <>
      <Cabecera
        titulo="Eventos"
        sub={sub}
        acciones={
          <>
            {crear}
            <button
              type="button"
              className="circ solo-ancho"
              aria-label="Buscar en todo el panel"
              title="Buscar en todo el panel (Ctrl+K)"
              aria-haspopup="dialog"
              onClick={panel.buscar}
            >
              <Glifo nombre="magnifying-glass" tam={20} />
            </button>
          </>
        }
      />
      {panel.sinRed}
      {eventos.data && eventos.data.length > 0 ? (
        <label className="busca">
          <Glifo nombre="magnifying-glass" tam={20} />
          <span className="vh">Buscar evento</span>
          <input
            type="search"
            value={filtros.q}
            placeholder="Nombre, recinto o ciudad"
            autoComplete="off"
            onChange={(e) => filtrar({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') filtrar({ q: '' });
            }}
          />
        </label>
      ) : null}

      {eventos.isError ? (
        <Estado
          error
          glifo="warning-circle"
          titulo="No pudimos cargar tus eventos"
          acciones={
            <button type="button" className="btn pri" onClick={() => void eventos.refetch()}>
              <Glifo nombre="arrow-clockwise" peso="bold" tam={20} />
              Reintentar
            </button>
          }
        >
          No se perdió nada. Revisa la conexión y vuelve a intentar.
        </Estado>
      ) : !eventos.data ? (
        <div className="esqueleto" aria-busy="true" aria-label="Cargando eventos">
          <div className="card hueso" />
          <div className="card hueso" />
        </div>
      ) : eventos.data.length === 0 ? (
        <Estado glifo="calendar-star" titulo="Todavía no hay eventos" acciones={crear}>
          Cuando crees el primero aparecerá aquí, con su portada y su ocupación.
        </Estado>
      ) : (
        <>
          <nav
            className={clasif.cancelados.length ? 'seg cuatro' : 'seg'}
            aria-label="Estado de los eventos"
          >
            {(
              [
                ['proximos', 'En venta'],
                ['borradores', 'Borradores'],
                ['pasados', 'Pasados'],
                ...(clasif.cancelados.length ? ([['cancelados', 'Cancelados']] as const) : []),
              ] as const
            ).map(([p, texto]) => (
              <Link
                key={p}
                href={href(p)}
                scroll={false}
                className={p === ver ? 'on' : undefined}
                aria-current={p === ver ? 'page' : undefined}
              >
                <span>{texto}</span> <span>{enPestana(p).length}</span>
              </Link>
            ))}
          </nav>

          {ver === 'proximos' && sinVender[0] && !filtrando ? (
            <section className="card sig">
              <div>
                <p className="kick">
                  Lo siguiente ·{' '}
                  {diasPara(sinVender[0].empieza, ahora) <= 0 ? 'es hoy' : 'es mañana'}
                </p>
                <b className="tt">«{sinVender[0].titulo}» no ha vendido ningún boleto</b>
                <p className="sub">
                  La función es el {cuandoEn(sinVender[0].empieza, sinVender[0].zona)}.
                  {sinVender.length > 1
                    ? ` Hay ${sinVender.length - 1} más así entre hoy y mañana.`
                    : ''}
                </p>
              </div>
              {hasCapability(role, 'marketing.manage') ? (
                <Link href="/campaigns" className="btn pri">
                  Preparar campaña
                </Link>
              ) : (
                <Link href={`/events/${sinVender[0].id}`} className="btn pri">
                  Abrir evento
                </Link>
              )}
            </section>
          ) : ver === 'proximos' && urge && !antesBorrador && !filtrando ? (
            <section className="card sig">
              <div>
                <p className="kick">Lo siguiente · urge vender</p>
                <b className="tt">
                  «{urge.titulo}» lleva {ENTERO.format(urge.vendidas)} de{' '}
                  {ENTERO.format(urge.capacidad)} boletos
                </b>
                <p className="sub">
                  La función es el {cuandoEn(urge.empieza, urge.zona)}.
                  {esperadoUrge != null ? ` A esta fecha debería llevar ${esperadoUrge} %.` : ''}
                </p>
              </div>
              {hasCapability(role, 'marketing.manage') ? (
                <Link href="/campaigns" className="btn pri">
                  Preparar campaña
                </Link>
              ) : (
                <Link href={`/events/${urge.id}`} className="btn pri">
                  Abrir evento
                </Link>
              )}
            </section>
          ) : ver === 'proximos' && borrador && !filtrando ? (
            <section className="card sig">
              <div>
                <p className="kick">Lo siguiente · sin publicar</p>
                <b className="tt">Falta publicar «{borrador.titulo}»</b>
                <p className="sub">La función es el {cuandoEn(borrador.empieza, borrador.zona)}.</p>
              </div>
              <Link
                href={puedeCrear ? `/events/${borrador.id}/edit` : `/events/${borrador.id}`}
                className="btn pri"
              >
                {puedeCrear ? 'Terminar borrador' : 'Ver borrador'}
              </Link>
            </section>
          ) : null}

          <div className="fil" data-scroll-x>
            <Link href="/calendar" className="chip">
              <Glifo nombre="calendar-blank" tam={20} />
              <span>Calendario</span>
            </Link>
            {recintos.length > 1 || ciudades.length > 1 || estados.length > 1 ? (
              <>
                {recintos.length > 1 ? (
                  <Filtro
                    nombre="Recinto"
                    todos="todos"
                    valor={filtros.recinto}
                    opciones={recintos}
                    onElegir={(v) => filtrar({ recinto: v })}
                  />
                ) : null}
                {ciudades.length > 1 ? (
                  <Filtro
                    nombre="Ciudad"
                    todos="todas"
                    valor={filtros.ciudad}
                    opciones={ciudades}
                    onElegir={(v) => filtrar({ ciudad: v })}
                  />
                ) : null}
                {estados.length > 1 ? (
                  <Filtro
                    nombre="Estado"
                    todos="todos"
                    valor={filtros.estado}
                    opciones={estados}
                    onElegir={(v) => filtrar({ estado: v })}
                  />
                ) : null}
              </>
            ) : null}
          </div>

          {lista.length === 0 ? (
            filtrando ? (
              <Estado
                glifo="magnifying-glass"
                titulo="Ningún evento coincide"
                acciones={
                  <button type="button" className="btn pri" onClick={() => filtrar(SIN_FILTROS)}>
                    Quitar filtros
                  </button>
                }
              >
                Prueba con otro nombre o quita algún filtro.
              </Estado>
            ) : (
              <Estado
                glifo="calendar-star"
                titulo={
                  ver === 'borradores'
                    ? 'No tienes borradores'
                    : ver === 'pasados'
                      ? 'Todavía no hay eventos pasados'
                      : ver === 'cancelados'
                        ? 'No hay eventos cancelados'
                        : 'No hay eventos en venta'
                }
                acciones={
                  <>
                    {puedeCrear && ver !== 'pasados' && ver !== 'cancelados' ? (
                      <Link href="/events/new" className="btn pri">
                        <Glifo nombre="plus" peso="bold" tam={20} />
                        Crear evento
                      </Link>
                    ) : null}
                    {ver !== 'proximos' ? (
                      <Link href={href('proximos')} className="btn lin">
                        Ver en venta
                      </Link>
                    ) : null}
                  </>
                }
              >
                {ver === 'borradores'
                  ? 'Cuando empieces un evento sin publicarlo, aparece aquí para terminarlo.'
                  : undefined}
              </Estado>
            )
          ) : (
            <ul className="evs">
              {visibles.map((e) => (
                <Tarjeta
                  key={e.id}
                  e={e}
                  pintado={pintar(e, ver)}
                  cobrado={ritmoPorId.get(e.id)?.grossRevenue ?? null}
                  puedeOrdenes={puedeOrdenes}
                  puedeEditar={puedeCrear}
                  onAcciones={() => setAcciones(e)}
                />
              ))}
            </ul>
          )}

          {paginas > 1 ? (
            <nav className="paginas" aria-label="Páginas">
              <span className="pasos">
                {pagina > 2 ? (
                  <Link href={href(ver, 1)} className="btn lin">
                    Primera
                  </Link>
                ) : null}
                {pagina > 1 ? (
                  <Link href={href(ver, pagina - 1)} className="btn lin">
                    Anteriores
                  </Link>
                ) : null}
              </span>
              <span className="sub" role="status">
                {desde}–{hasta} de {lista.length}
              </span>
              <span className="pasos">
                {pagina < paginas ? (
                  <Link href={href(ver, pagina + 1)} className="btn lin">
                    Siguientes
                  </Link>
                ) : null}
                {pagina < paginas - 1 ? (
                  <Link href={href(ver, paginas)} className="btn lin">
                    Última
                  </Link>
                ) : null}
              </span>
            </nav>
          ) : null}
        </>
      )}

      {acciones ? (
        <Acciones
          e={acciones}
          puedeEditar={puedeCrear}
          puedeOrdenes={puedeOrdenes}
          puedeAnalizar={hasCapability(role, 'analytics.view')}
          onCerrar={() => setAcciones(null)}
        />
      ) : null}
    </>
  );
}

function Filtro({
  nombre,
  todos,
  valor,
  opciones,
  onElegir,
}: {
  nombre: string;
  todos: string;
  valor: string;
  opciones: readonly string[];
  onElegir: (v: string) => void;
}) {
  return (
    <label className="chip">
      <span>
        {nombre}
        {valor ? `: ${valor}` : <i className="sin-elegir">: {todos}</i>}
      </span>
      <Glifo nombre="caret-down" peso="bold" tam={16} />
      <select aria-label={nombre} value={valor} onChange={(e) => onElegir(e.target.value)}>
        <option value="">{todos === 'todas' ? 'Todas' : 'Todos'}</option>
        {opciones.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tarjeta({
  e,
  pintado,
  cobrado,
  puedeOrdenes,
  puedeEditar,
  onAcciones,
}: {
  e: Evento;
  pintado: Pintado;
  cobrado: number | null;
  puedeOrdenes: boolean;
  puedeEditar: boolean;
  onAcciones: () => void;
}) {
  const o = ocupacion(e);
  const pct = pctTexto(o.pct, o.vendidas);
  return (
    <li className="card ev">
      <Link href={`/events/${e.id}`} className="abre">
        <span className="arte" style={{ ['--matiz' as string]: matizDeCategoria(e.categoria) }}>
          <EventoArte
            artwork={e.artwork}
            imagen={e.imagen}
            variante="card"
            sizes="56px"
            ancho={56}
            glifo={glifoDeCategoria(e.categoria)}
            respaldo={e.empieza ? <DiaArte iso={e.empieza} zona={e.zona} /> : undefined}
          />
        </span>
        <span className="tx">
          <b className="tt">{e.titulo}</b>
          <span>
            {cuandoEn(e.empieza, e.zona)}
            {e.recinto ? ` · ${e.recinto}` : ''}
          </span>
          <span className={pintado.tono ? `pill ${pintado.tono}` : 'pill'}>{pintado.texto}</span>
        </span>
      </Link>
      <div className="av2">
        {e.estado === 'DRAFT' ? (
          <p>
            <span>
              {o.cupo > 0 ? `${ENTERO.format(o.cupo)} lugares` : 'Falta definir los lugares'}
            </span>
          </p>
        ) : o.pct == null || e.estado === 'CANCELLED' ? (
          <p>
            <span>{ENTERO.format(o.vendidas)} boletos vendidos</span>
          </p>
        ) : (
          <>
            <p>
              <span>
                {ENTERO.format(o.vendidas)} de {ENTERO.format(o.cupo)} boletos
              </span>
              <span className="va">
                <b>{pct}</b>
                {pintado.esperado != null
                  ? ` · debería llevar ${pintado.esperado} %`
                  : o.vendidas < o.cupo
                    ? ` · faltan ${ENTERO.format(o.cupo - o.vendidas)}`
                    : ''}
              </span>
            </p>
            <div
              className="barra"
              role="img"
              aria-label={`${pct} vendido${pintado.esperado != null ? `, debería llevar ${pintado.esperado} %` : ''}`}
            >
              <u style={{ width: `${o.pct}%` }} />
              {pintado.esperado != null ? <s style={{ width: `${pintado.esperado}%` }} /> : null}
            </div>
          </>
        )}
      </div>
      {e.estado === 'DRAFT' && puedeEditar ? (
        <Link href={`/events/${e.id}/edit`} className="fig">
          <span>Sin publicar</span>
          <b>
            Terminar
            <Glifo nombre="caret-right" peso="bold" tam={16} />
          </b>
        </Link>
      ) : puedeOrdenes ? (
        <Link href={`/orders?evento=${encodeURIComponent(e.id)}`} className="fig">
          <span>
            {cobrado != null ? 'Vendido con cargos' : 'Ventas'}
            <Glifo nombre="caret-right" peso="bold" tam={16} />
          </span>
          {cobrado != null ? (
            <b className={cobrado > 0 ? undefined : 'cero'}>{dinero(cobrado)}</b>
          ) : null}
        </Link>
      ) : (
        <span className="fig nada" />
      )}
      <button
        type="button"
        className="mas-ev"
        aria-label={`Más acciones de ${e.titulo}`}
        aria-haspopup="dialog"
        onClick={onAcciones}
      >
        <Glifo nombre="dots-three" peso="bold" tam={20} />
      </button>
    </li>
  );
}

/** Las acciones del menú de cada evento, las mismas de siempre. */
function Acciones({
  e,
  puedeEditar,
  puedeOrdenes,
  puedeAnalizar,
  onCerrar,
}: {
  e: Evento;
  puedeEditar: boolean;
  puedeOrdenes: boolean;
  puedeAnalizar: boolean;
  onCerrar: () => void;
}) {
  const [vista, setVista] = useState(false);
  const primero = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primero.current?.focus();
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onCerrar();
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  const publicado = e.estado === 'SCHEDULED' || e.estado === 'LIVE';
  const items = [
    { texto: 'Abrir evento', href: `/events/${e.id}` },
    ...(puedeEditar ? [{ texto: 'Editar', href: `/events/${e.id}/edit` }] : []),
    ...(puedeOrdenes
      ? [{ texto: 'Ventas del evento', href: `/orders?evento=${encodeURIComponent(e.id)}` }]
      : []),
    ...(puedeAnalizar ? [{ texto: 'Estadísticas', href: `/events/${e.id}/analytics` }] : []),
  ];
  if (vista) {
    return (
      <VistaTienda
        url={`${WEB_URL}/events/${encodeURIComponent(e.slug)}`}
        titulo={e.titulo}
        onCerrar={() => setVista(false)}
      />
    );
  }
  return (
    <div className="velo" onClick={onCerrar}>
      <section
        className="card buscador"
        role="dialog"
        aria-modal="true"
        aria-label={`Acciones de ${e.titulo}`}
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="enc">
          <h2>{e.titulo}</h2>
          <button
            ref={primero}
            type="button"
            className="circ"
            aria-label="Cerrar"
            onClick={onCerrar}
          >
            <Glifo nombre="x" peso="bold" tam={16} />
          </button>
        </div>
        <ul>
          {items.map((i) => (
            <li key={i.texto}>
              <Link href={i.href} className="fila">
                <span className="tx">
                  <b>{i.texto}</b>
                </span>
                <span className="ch">
                  <Glifo nombre="caret-right" peso="bold" tam={16} />
                </span>
              </Link>
            </li>
          ))}
          {publicado ? (
            <li>
              <button type="button" className="fila" onClick={() => setVista(true)}>
                <span className="tx">
                  <b>Ver en la tienda</b>
                </span>
                <span className="ch">
                  <Glifo nombre="caret-right" peso="bold" tam={16} />
                </span>
              </button>
            </li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
