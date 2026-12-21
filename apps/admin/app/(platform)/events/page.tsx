'use client';

/**
 * Eventos — la cartelera (sistema V4).
 *
 * «Próximas fechas» (28 días con la portada de cada evento), pestañas Próximos / Pasados / Borradores con su cuenta,
 * filtros por recinto, ciudad y estado, búsqueda (la local y la global del marco) y lista de 12 en 12 con ocupación
 * real. Pestaña y página viven en la dirección (`?ver=`, `?pagina=`). Todo sale de `GET /admin/events`.
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { V4Button, V4Card, V4Icon, V4Skeleton, V4State, V4Tabs } from '@boletera/ui';
import { WEB_URL } from '@/lib/web-url';
import { hasCapability } from '@/lib/permissions';
import { listEvents } from '@/lib/platform-api';
import { useEventSalesPace } from '@/lib/queries/metrics';
import { paceStatus } from '../dashboard/_lib/derive';
import { cuenta } from '../_listas/dinero';
import { claveDiaMx } from '../_listas/fechas';
import { ListaCabecera } from '../_listas/ListaCabecera';
import { ListaError, ListaSinOrganizacion, ListaSinSesion } from '../_listas/ListaEstados';
import { ListaFiltro } from '../_listas/ListaFiltro';
import { ListaRoot } from '../_listas/ListaRoot';
import { useSession } from './_shared/api-state';
import { AdminFrame, useAdminFrame } from './_ticket/AdminFrame';
import { statusLabel } from './_ticket/read';
import { EncabezadoColumnas, FilaEvento, Paginas } from './_lista/EventosLista';
import { ProximasFechas } from './_lista/ProximasFechas';
import type { AccionMenu } from './_lista/MenuFila';
import {
  POR_PAGINA,
  SIN_FILTROS,
  clasificar,
  coincide,
  distintos,
  estadoDe,
  leerEventos,
  leerPestana,
  paginaValida,
  rango,
  totalPaginas,
  ventanaPaginas,
  type EstadoVisible,
  type Evento,
  type FiltrosEvento,
  type Pestana,
} from './_lista/eventos';
import s from './_lista/eventos.module.scss';

export default function EventsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ListaRoot label="Eventos">
          <EventosBody />
        </ListaRoot>
      </AdminFrame>
    </Suspense>
  );
}

const NOMBRE_PESTANA: Record<Pestana, string> = {
  proximos: 'próximos',
  pasados: 'pasados',
  borradores: 'borradores',
};

/** Orden en que se ofrecen los estados en el filtro. */
const ORDEN_ESTADOS = [
  'en-venta',
  'ultimos',
  'lento',
  'ritmo',
  'agotado',
  'en-curso',
  'reprogramado',
  'borrador',
  'cancelado',
  'terminado',
];

function EventosBody() {
  const session = useSession();
  const frame = useAdminFrame();
  const params = useSearchParams();
  const token = session.token;
  const puedeCrear = hasCapability(session.role, 'events.manage');
  const puedeOrdenes = hasCapability(session.role, 'orders.view');

  const [eventos, setEventos] = useState<Evento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const [filtros, setFiltros] = useState<FiltrosEvento>(SIN_FILTROS);
  // «Ahora» se fija al cargar: la lista no cambia de pestaña sola mientras se mira.
  const [ahora, setAhora] = useState(() => Date.now());

  // El mismo ritmo que el Tablero: un evento «Crítico» allá no puede decir solo «En venta» aquí.
  const ritmo = useEventSalesPace();
  const ritmoPorId = useMemo(
    () => new Map((ritmo.data?.events ?? []).map((fila) => [fila.eventId, paceStatus(fila)])),
    [ritmo.data]
  );

  useEffect(() => {
    if (!token) {
      if (session.status !== 'loading') setCargando(false);
      return;
    }
    let vivo = true;
    setCargando(true);
    setError(null);
    listEvents(token)
      .then((filas) => {
        if (!vivo) return;
        setEventos(leerEventos(filas));
        setAhora(Date.now());
      })
      .catch((e: unknown) => {
        if (vivo) setError(e);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, session.status, nonce]);

  const pestana = leerPestana(params.get('ver'));
  const hoy = claveDiaMx(ahora) ?? '';

  const clasif = useMemo(() => clasificar(eventos, ahora), [eventos, ahora]);

  const estadoDeEvento = (e: Evento, p: Pestana): EstadoVisible =>
    estadoDe(e, { pestana: p, ritmo: ritmoPorId.get(e.id), ahora, etiqueta: statusLabel });

  // Búsqueda: la de aquí y la global del marco; las dos a la vez, ninguna se pierde.
  const consulta = [filtros.q, frame.query].map((t) => t.trim()).filter(Boolean);
  const coincideBusqueda = (e: Evento, p: Pestana) => {
    const palabra = estadoDeEvento(e, p).palabra;
    if (filtros.recinto && e.recinto !== filtros.recinto) return false;
    if (filtros.ciudad && e.ciudad !== filtros.ciudad) return false;
    return consulta.every((q) => coincide(e, filtrosConTexto(q), palabra));
  };
  const coincideTodo = (e: Evento, p: Pestana) =>
    coincideBusqueda(e, p) && (!filtros.estado || estadoDeEvento(e, p).clave === filtros.estado);

  // Cuenta de cada pestaña con los filtros puestos; el estado solo aplica en la pestaña abierta.
  const enPestana = (p: Pestana) =>
    clasif[p].filter((e) => (p === pestana ? coincideTodo(e, p) : coincideBusqueda(e, p)));
  const lista = enPestana(pestana);
  const conteos = {
    proximos: enPestana('proximos').length,
    pasados: enPestana('pasados').length,
    borradores: enPestana('borradores').length,
  };

  const paginas = totalPaginas(lista.length);
  const pagina = paginaValida(params.get('pagina'), lista.length);
  const { desde, hasta } = rango(pagina, lista.length);
  const visibles = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const recintos = distintos(eventos.map((e) => e.recinto));
  const ciudades = distintos(eventos.map((e) => e.ciudad));
  const estadosPresentes = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const e of clasif[pestana]) {
      const est = estadoDe(e, {
        pestana,
        ritmo: ritmoPorId.get(e.id),
        ahora,
        etiqueta: statusLabel,
      });
      mapa.set(est.clave, est.palabra);
    }
    return [...mapa.entries()].sort(
      (a, b) =>
        (ORDEN_ESTADOS.indexOf(a[0]) + 1 || 99) - (ORDEN_ESTADOS.indexOf(b[0]) + 1 || 99) ||
        a[1].localeCompare(b[1], 'es')
    );
  }, [clasif, pestana, ritmoPorId, ahora]);

  const filtrando = !!(
    filtros.recinto ||
    filtros.ciudad ||
    filtros.estado ||
    filtros.q.trim() ||
    frame.query.trim()
  );
  const limpiar = () => setFiltros(SIN_FILTROS);

  const href = (ver: Pestana, pag?: number) => {
    const q = new URLSearchParams();
    if (ver !== 'proximos') q.set('ver', ver);
    if (pag && pag > 1) q.set('pagina', String(pag));
    const texto = q.toString();
    return texto ? `/events?${texto}` : '/events';
  };

  const accionesDe = (e: Evento): AccionMenu[] => {
    const publicado = e.estado === 'SCHEDULED' || e.estado === 'LIVE';
    return [
      { clave: 'abrir', texto: 'Abrir evento', href: `/events/${e.id}` },
      ...(puedeCrear ? [{ clave: 'editar', texto: 'Editar', href: `/events/${e.id}/edit` }] : []),
      ...(puedeOrdenes
        ? [
            {
              clave: 'ordenes',
              texto: 'Órdenes del evento',
              href: `/orders?evento=${encodeURIComponent(e.id)}`,
            },
          ]
        : []),
      { clave: 'analitica', texto: 'Estadísticas', href: `/events/${e.id}/analytics` },
      ...(publicado
        ? [
            {
              clave: 'tienda',
              texto: 'Ver en la tienda',
              href: `${WEB_URL}/events/${encodeURIComponent(e.slug)}`,
              externa: true,
            },
          ]
        : []),
    ];
  };

  if (session.status === 'anonymous') return <ListaSinSesion />;
  if (session.status === 'no-org') return <ListaSinOrganizacion />;

  const total = eventos.length;
  const subtitulo =
    cargando || error || total === 0
      ? undefined
      : [
          `${cuenta(total)} ${total === 1 ? 'evento' : 'eventos'} en total`,
          `${cuenta(clasif.proximos.length)} ${clasif.proximos.length === 1 ? 'próximo' : 'próximos'}`,
          ciudades.length > 0
            ? `${ciudades.length} ${ciudades.length === 1 ? 'ciudad' : 'ciudades'}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ');

  const crear = puedeCrear ? (
    <V4Button as={Link} href="/events/new" variant="primary" aria-label="Crear evento">
      <V4Icon name="plus" size={18} />
      <span className={s.etiquetaLarga}>Crear evento</span>
      <span className={s.etiquetaCorta}>Crear</span>
    </V4Button>
  ) : null;

  const buscador = (
    <label className={s.buscar}>
      <V4Icon name="magnifying-glass" size={18} />
      <input
        type="search"
        value={filtros.q}
        placeholder="Buscar evento"
        aria-label="Buscar evento"
        autoComplete="off"
        onChange={(e) => setFiltros((f) => ({ ...f, q: e.target.value }))}
      />
    </label>
  );

  return (
    <>
      <ListaCabecera
        titulo="Eventos"
        subtitulo={subtitulo}
        accion={
          <>
            <V4Button as={Link} href="/calendar" variant="secondary" aria-label="Calendario">
              <V4Icon name="calendar-blank" size={18} />
              <span className={s.etiquetaCal}>Calendario</span>
            </V4Button>
            {crear}
          </>
        }
      />

      {error ? (
        <ListaError error={error} onRetry={() => setNonce((n) => n + 1)} />
      ) : cargando ? (
        <div aria-busy="true" aria-label="Cargando eventos">
          <V4Skeleton height={150} style={{ borderRadius: 24 }} />
          <V4Skeleton height={44} style={{ margin: '24px 0 16px', maxWidth: 420 }} />
          <V4Card className={s.tarjeta}>
            <div className={s.esqueleto}>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i}>
                  <V4Skeleton height={74} style={{ borderRadius: 16 }} />
                  <div>
                    <V4Skeleton width="55%" height={16} />
                    <V4Skeleton width="35%" height={12} style={{ marginTop: 8 }} />
                  </div>
                  <V4Skeleton width="80%" height={14} />
                </div>
              ))}
            </div>
          </V4Card>
        </div>
      ) : total === 0 ? (
        <V4State icon="calendar-blank" title="Todavía no hay eventos" action={crear}>
          Cuando crees el primero aparecerá aquí, con su portada y su ocupación.
        </V4State>
      ) : (
        <>
          <ProximasFechas proximos={clasif.proximos} hoy={hoy} />

          {/* En 360 px las pestañas pueden deslizarse (borde con degradado): es a propósito. */}
          <div data-scroll-x="">
            <V4Tabs
              className={s.pestanas}
              label="Qué eventos ver"
              activeId={pestana}
              items={[
                {
                  id: 'proximos',
                  label: 'Próximos',
                  href: href('proximos'),
                  count: conteos.proximos,
                },
                { id: 'pasados', label: 'Pasados', href: href('pasados'), count: conteos.pasados },
                ...(clasif.borradores.length > 0
                  ? [
                      {
                        id: 'borradores',
                        label: 'Borradores',
                        href: href('borradores'),
                        count: conteos.borradores,
                      },
                    ]
                  : []),
              ]}
              renderLink={(p) => (
                <Link
                  href={p.href}
                  scroll={false}
                  className={p.className}
                  aria-current={p['aria-current']}
                >
                  {p.children}
                </Link>
              )}
            />
          </div>

          <V4Card className={s.tarjeta} aria-label="Eventos">
            <div className={s.buscarTel}>{buscador}</div>
            <div className={s.filtros}>
              {recintos.length > 1 ? (
                <ListaFiltro
                  compacto
                  etiqueta="Recinto"
                  icono="map-pin"
                  valor={filtros.recinto}
                  opciones={[
                    { value: '', label: 'Todos los recintos' },
                    ...recintos.map((r) => ({ value: r, label: r })),
                  ]}
                  onChange={(v) => setFiltros((f) => ({ ...f, recinto: v }))}
                />
              ) : null}
              {ciudades.length > 1 ? (
                <ListaFiltro
                  compacto
                  etiqueta="Ciudad"
                  icono="storefront"
                  valor={filtros.ciudad}
                  opciones={[
                    { value: '', label: 'Todas las ciudades' },
                    ...ciudades.map((c) => ({ value: c, label: c })),
                  ]}
                  onChange={(v) => setFiltros((f) => ({ ...f, ciudad: v }))}
                />
              ) : null}
              {estadosPresentes.length > 1 ? (
                <ListaFiltro
                  compacto
                  etiqueta="Estado"
                  icono="sliders-horizontal"
                  valor={filtros.estado}
                  opciones={[
                    { value: '', label: 'Todos los estados' },
                    ...estadosPresentes.map(([clave, palabra]) => ({
                      value: clave,
                      label: palabra,
                    })),
                  ]}
                  onChange={(v) => setFiltros((f) => ({ ...f, estado: v }))}
                />
              ) : null}
              {buscador}
            </div>

            {lista.length === 0 ? (
              <div className={s.vacio}>
                <V4State
                  icon={filtrando ? 'magnifying-glass' : 'calendar-blank'}
                  title={
                    filtrando
                      ? 'Ningún evento coincide con lo que buscas'
                      : pestana === 'proximos'
                        ? 'No hay eventos próximos'
                        : pestana === 'pasados'
                          ? 'Todavía no hay eventos pasados'
                          : 'No hay borradores'
                  }
                  action={
                    filtrando ? (
                      <V4Button variant="secondary" onClick={limpiar}>
                        Limpiar filtros
                      </V4Button>
                    ) : pestana === 'proximos' ? (
                      crear
                    ) : undefined
                  }
                >
                  {filtrando ? 'Prueba con otro nombre o quita algún filtro.' : undefined}
                </V4State>
              </div>
            ) : (
              <div className={s.cuadro}>
                <EncabezadoColumnas />
                <ul className={s.lista}>
                  {visibles.map((e) => (
                    <FilaEvento
                      key={e.id}
                      evento={e}
                      estado={estadoDeEvento(e, pestana)}
                      hoy={hoy}
                      acciones={accionesDe(e)}
                    />
                  ))}
                </ul>
                <div className={s.pie}>
                  <span role="status">
                    <span className={s.soloEscritorio}>Mostrando </span>
                    {desde === hasta ? cuenta(desde) : `${cuenta(desde)}–${cuenta(hasta)}`} de{' '}
                    {cuenta(lista.length)} {NOMBRE_PESTANA[pestana]}
                  </span>
                  <Paginas
                    actual={pagina}
                    total={paginas}
                    href={(n) => href(pestana, n)}
                    numeros={ventanaPaginas(pagina, paginas)}
                  />
                </div>
              </div>
            )}
          </V4Card>
        </>
      )}
    </>
  );
}

/** Filtros vacíos con solo el texto de búsqueda (recinto y ciudad se aplican aparte). */
function filtrosConTexto(q: string): FiltrosEvento {
  return { ...SIN_FILTROS, q };
}
