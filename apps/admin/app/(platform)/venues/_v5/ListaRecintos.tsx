'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { V4Button, V4Icon, V4Skeleton, V4State } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { AnonymousView, NoOrgView, useSession } from '../../events/_shared/api-state';
import { formatCount } from '../../events/_ticket/read';
import { CreateVenuePanel } from '../_components/CreateVenuePanel';
import { failMessage, mainLayout, readVenue, type Venue } from '../_lib/ficha';
import { MiniPlano } from './MiniPlano';
import { Buscador } from '../../_listas/Panel';
import { ListaFiltro } from '../../_listas/ListaFiltro';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import s from './recintos.module.scss';

const ESTADO_PLANO: Record<string, { texto: string; tono: 'ok' | 'aviso' | 'quieto' }> = {
  PUBLISHED: { texto: 'Plano publicado', tono: 'ok' },
  IN_REVIEW: { texto: 'Plano en revisión', tono: 'aviso' },
  DRAFT: { texto: 'Plano en borrador', tono: 'aviso' },
  ARCHIVED: { texto: 'Plano archivado', tono: 'quieto' },
};

function ciudades(venues: Venue[]): number {
  return new Set(venues.map((v) => (v.city ?? '').trim().toLowerCase()).filter(Boolean)).size;
}

/** «Teatro (5,634)» → «Teatro»: el aforo ya va en su columna. */
function nombrePlano(name: string | null): string | null {
  const limpio = (name ?? '').replace(/\s*\([\d.,\s]+\)\s*$/, '').trim();
  return limpio || null;
}

const sinAcentos = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function plural(n: number, uno: string, varios: string): string {
  return `${formatCount(n)} ${n === 1 ? uno : varios}`;
}

export function ListaRecintos() {
  const session = useSession();
  const token = session.token;
  const puedeVer = hasCapability(session.role, 'venues.view');
  const puedeEditar = hasCapability(session.role, 'venues.editMap');
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [creando, setCreando] = useState(false);
  // Panel nuevo: buscar y elegir ciudad en vez de recorrer la lista; las cifras van en el subtítulo.
  const nuevo = usePanelNuevo();
  const [busca, setBusca] = useState('');
  const [ciudad, setCiudad] = useState('');

  useEffect(() => {
    if (!token || !puedeVer) return;
    let vivo = true;
    setFallo(null);
    adminApi<unknown>('/admin/venues', token)
      .then((payload) => {
        if (!vivo) return;
        const lista = Array.isArray(payload) ? payload : [];
        setVenues(
          lista.flatMap((item) => {
            const venue = readVenue(item);
            return venue ? [venue] : [];
          })
        );
      })
      .catch((cause: unknown) => {
        if (vivo) setFallo(failMessage(cause));
      });
    return () => {
      vivo = false;
    };
  }, [token, puedeVer, intento]);

  const resumen = useMemo(() => {
    const lista = venues ?? [];
    const aforo = lista.reduce((suma, v) => suma + (v.totalCapacity ?? 0), 0);
    const fechas = lista.reduce((suma, v) => suma + v.blackouts.length, 0);
    return {
      aforo,
      fechas,
      conFechas: lista.filter((v) => v.blackouts.length > 0).length,
      ciudades: ciudades(lista),
      hayAccesibles: lista.some((v) => (v.accessibilitySeats ?? 0) > 0),
      hayBloqueos: fechas > 0,
    };
  }, [venues]);

  if (session.status === 'loading') return <Cargando />;
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!puedeVer) {
    return (
      <V4State title="Tu rol no ve los recintos" icon="lock-simple">
        Pídele a quien administra la cuenta que te dé el permiso de recintos.
      </V4State>
    );
  }
  if (fallo) {
    return (
      <V4State
        kind="error"
        title="No se pudieron abrir los recintos"
        action={
          <V4Button variant="secondary" onClick={() => setIntento((n) => n + 1)}>
            Reintentar
          </V4Button>
        }
      >
        {fallo}
      </V4State>
    );
  }
  if (venues === null) return <Cargando />;

  const listaCiudades = [...new Set(venues.map((v) => (v.city ?? '').trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, 'es-MX')
  );
  const aguja = sinAcentos(busca.trim());
  const visibles = venues.filter(
    (v) =>
      (!ciudad || (v.city ?? '').trim() === ciudad) &&
      (!aguja || sinAcentos(`${v.name} ${v.city ?? ''}`).includes(aguja))
  );
  const columnas =
    resumen.hayAccesibles && resumen.hayBloqueos
      ? s.cols3
      : resumen.hayAccesibles || resumen.hayBloqueos
        ? s.cols2
        : s.cols1;

  return (
    <div className={s.pagina}>
      <header className={s.cabeza}>
        <div className={s.cabezaTexto}>
          <h1 className={s.titulo}>Recintos</h1>
          <p className={s.sub}>
            {venues.length === 0
              ? 'Todavía no hay recintos.'
              : `${plural(venues.length, 'recinto', 'recintos')} · ${plural(resumen.ciudades, 'ciudad', 'ciudades')}${nuevo ? ` · ${formatCount(resumen.aforo)} lugares` : ''}`}
          </p>
        </div>
        {puedeEditar && !creando ? (
          <V4Button variant="primary" onClick={() => setCreando(true)}>
            <V4Icon name="plus" size={16} />
            Crear recinto
          </V4Button>
        ) : null}
      </header>

      {puedeEditar && creando && token ? (
        <div className={s.crear}>
          <CreateVenuePanel token={token} onClose={() => setCreando(false)} />
        </div>
      ) : null}

      {venues.length === 0 ? (
        <V4State
          title="Todavía no hay recintos"
          icon="map-trifold"
          action={
            puedeEditar && !creando ? (
              <V4Button variant="primary" onClick={() => setCreando(true)}>
                Crear recinto
              </V4Button>
            ) : undefined
          }
        >
          {puedeEditar
            ? 'Crea el primero y dibuja su plano de butacas.'
            : 'Quien administra la cuenta puede dar de alta el primero.'}
        </V4State>
      ) : (
        <>
          {nuevo ? (
            <div className={s.barra}>
              <Buscador
                valor={busca}
                onChange={setBusca}
                etiqueta="Buscar recintos por nombre o ciudad"
                placeholder="Recinto o ciudad"
              />
              <ListaFiltro
                etiqueta="Ciudad"
                icono="map-pin"
                valor={ciudad}
                opciones={[
                  { value: '', label: 'Todas las ciudades' },
                  ...listaCiudades.map((c) => ({ value: c, label: c })),
                ]}
                onChange={setCiudad}
              />
            </div>
          ) : (
            <ul className={s.cifras} aria-label="Resumen de recintos">
              <li>
                <a href="#lista-recintos" className={s.cifra}>
                  <span className={s.cifraEt}>Recintos</span>
                  <span className={s.cifraValor}>{formatCount(venues.length)}</span>
                  <span className={s.cifraNota}>
                    {plural(resumen.ciudades, 'ciudad', 'ciudades')}
                  </span>
                </a>
              </li>
              <li>
                <Link href="/reports/egress" className={s.cifra}>
                  <span className={s.cifraEt}>Aforo combinado</span>
                  <span className={s.cifraValor}>{formatCount(resumen.aforo)}</span>
                  <span className={s.cifraNota}>butacas y lugares</span>
                </Link>
              </li>
              <li>
                <Link href="/calendar" className={s.cifra}>
                  <span className={s.cifraEt}>Fechas bloqueadas</span>
                  <span className={s.cifraValor}>{formatCount(resumen.fechas)}</span>
                  <span className={s.cifraNota}>
                    {resumen.conFechas > 0
                      ? `en ${plural(resumen.conFechas, 'recinto', 'recintos')}`
                      : 'ninguna por ahora'}
                  </span>
                </Link>
              </li>
            </ul>
          )}

          {visibles.length === 0 ? (
            <V4State title="Ningún recinto coincide" icon="map-trifold">
              Prueba con otro nombre o con todas las ciudades.
            </V4State>
          ) : null}
          <ul
            id="lista-recintos"
            className={`${s.lista} ${nuevo ? s.compacta : ''}`}
            hidden={visibles.length === 0}
            aria-label="Recintos"
          >
            <li className={`${s.encabezado} ${columnas}`} aria-hidden="true">
              <span />
              <span>Recinto</span>
              <span>Aforo</span>
              {resumen.hayAccesibles ? <span>Accesibles</span> : null}
              {resumen.hayBloqueos ? <span>Bloqueos</span> : null}
              <span />
            </li>
            {visibles.map((venue) => (
              <FilaRecinto
                key={venue.id}
                venue={venue}
                token={token ?? ''}
                columnas={columnas}
                accesibles={resumen.hayAccesibles}
                bloqueos={resumen.hayBloqueos}
                puedeEditar={puedeEditar}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FilaRecinto({
  venue,
  token,
  columnas,
  accesibles,
  bloqueos,
  puedeEditar,
}: {
  venue: Venue;
  token: string;
  columnas: string;
  accesibles: boolean;
  bloqueos: boolean;
  puedeEditar: boolean;
}) {
  const plano = mainLayout(venue);
  const conPlano = Boolean(plano && (plano.sections ?? 0) > 0);
  const estado = conPlano && plano?.publishStatus ? ESTADO_PLANO[plano.publishStatus] : null;
  const nuevo = usePanelNuevo();
  const eventos = venue.eventsCount ?? 0;
  // «Puebla, Puebla» y «Ciudad de México, CDMX» dicen dos veces lo mismo.
  const repetido = venue.state === venue.city || venue.state === 'CDMX';
  const lugar =
    [venue.city, nuevo && venue.city && repetido ? null : venue.state].filter(Boolean).join(', ') ||
    'Sin ciudad';
  const tipo = conPlano ? nombrePlano(plano?.name ?? null) : null;
  const fechas = venue.blackouts.length;
  return (
    <li className={`${s.fila} ${columnas}`}>
      <div className={`${s.miniatura} ${conPlano ? '' : s.miniaturaVacia}`} aria-hidden="true">
        {conPlano ? (
          <MiniPlano
            token={token}
            venueId={venue.id}
            relleno={
              <>
                <V4Icon name="map-trifold" size={24} />
                <b>{formatCount(plano?.sections ?? null)}</b>
                <span>{plano?.sections === 1 ? 'sección' : 'secciones'}</span>
              </>
            }
          />
        ) : (
          <>
            <V4Icon name="map-trifold" size={24} />
            <span>Plano bajo pedido</span>
          </>
        )}
      </div>
      <div className={s.quien}>
        <Link href={`/venues/${venue.id}`} className={s.nombre}>
          {venue.name}
        </Link>
        <span className={s.lugar}>
          {lugar}
          {nuevo ? '' : tipo ? ` · ${tipo}` : conPlano ? '' : ' · cupo declarado'}
        </span>
        {/* Panel nuevo: un recinto con eventos ya vende con su plano; ahí interesa cuántos lleva, no el borrador. */}
        {nuevo && conPlano && eventos > 0 ? (
          <span className={s.lugar}>{plural(eventos, 'evento', 'eventos')} en total</span>
        ) : nuevo && estado?.tono === 'ok' ? null : estado ? (
          <span className={s.estado} data-tono={estado.tono}>
            {estado.texto}
          </span>
        ) : (
          <span className={s.estado} data-tono="quieto">
            Plano bajo pedido
          </span>
        )}
      </div>
      <dl className={s.datos}>
        <div className={s.dato}>
          <dt>Aforo</dt>
          <dd>
            {formatCount(venue.totalCapacity)}
            {nuevo ? <small> lugares</small> : null}
          </dd>
        </div>
        {accesibles ? (
          <div className={s.dato}>
            <dt>Accesibles</dt>
            <dd>{formatCount(venue.accessibilitySeats)}</dd>
          </div>
        ) : null}
        {bloqueos ? (
          <div className={`${s.dato} ${fechas === 0 ? s.datoSuave : ''}`}>
            <dt>Bloqueos</dt>
            <dd>{fechas === 0 ? '—' : plural(fechas, 'fecha', 'fechas')}</dd>
          </div>
        ) : null}
      </dl>
      <div className={s.acciones}>
        {conPlano ? (
          <V4Button as={Link} href={`/venues/${venue.id}/map`} variant="secondary">
            <V4Icon name="map-trifold" size={16} />
            Plano
          </V4Button>
        ) : puedeEditar ? (
          <V4Button as={Link} href={`/venues/${venue.id}/map`} variant="secondary">
            <V4Icon name="plus" size={16} />
            Crear plano
          </V4Button>
        ) : (
          <span />
        )}
        {/* Panel nuevo: todo el renglón abre la ficha. */}
        {nuevo ? null : (
          <V4Button as={Link} href={`/venues/${venue.id}`} variant="ghost">
            Abrir ficha
          </V4Button>
        )}
      </div>
    </li>
  );
}

function Cargando() {
  return (
    <div className={s.pagina} aria-busy="true" aria-label="Cargando recintos">
      <V4Skeleton height={44} width={240} radius={12} />
      <V4Skeleton height={104} radius={24} />
      <V4Skeleton height={420} radius={24} />
    </div>
  );
}
