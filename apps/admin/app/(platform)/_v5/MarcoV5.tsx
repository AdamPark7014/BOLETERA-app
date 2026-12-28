'use client';

import Link from 'next/link';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { V4Button, V4Icon, V4Kbd, V4Live, V4Logo, V4Root, V4State } from '@boletera/ui';
import '@boletera/ui/src/styles/v4.scss';
import { useConnectionStatus } from '@/components/shell/use-connection-status';
import { useAvisos } from '../events/_ticket/NotificationBell';
import type { IndexSection } from '../events/_ticket/catalog';
import { IconoModulo } from './IconoModulo';
import { ETIQUETA_BARRA, moduloDeSeccion } from './modulos';
import { useNombreOrganizacion } from './useOrganizacion';
import { useTemaV5, type TemaV5 } from './useTemaV5';
import s from './MarcoV5.module.scss';
import { bloquearScroll } from '@/lib/bloqueo-scroll';

export type HitV5 = {
  key: string;
  href: string;
  label: string;
  meta: string;
  group: 'Pantallas' | 'Eventos' | 'Órdenes';
};

export type MarcoV5Props = {
  children: ReactNode;
  sections: IndexSection[];
  activeSection: string | null;
  marked: string | null;
  eventId: string | null;
  /** Título corto de la pantalla (barra superior del teléfono). */
  titulo: string;
  /** Si la pantalla no está permitida para el rol: título y a dónde volver. */
  bloqueado: { titulo: string; href: string } | null;
  role: string | null;
  token: string | null;
  organizationId: string | null;
  nombre: string | null;
  correo: string | null;
  rolNombre: string;
  iniciales: string;
  query: string;
  onQuery: (valor: string) => void;
  searchOpen: boolean;
  onSearchOpen: (abierto: boolean) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  hits: HitV5[];
  searching: boolean;
  onEnter: () => void;
  menuOpen: boolean;
  onMenu: (abierto: boolean) => void;
  dayHref: string | null;
  canExport: boolean;
  onSalir: () => void;
};

export const TemaContext = createContext<TemaV5>('light');

/** Tema vigente del marco v5 (las gráficas y mapas que pintan en canvas lo necesitan). */
export function useTemaMarco(): TemaV5 {
  return useContext(TemaContext);
}

function Conexion() {
  const estado = useConnectionStatus();
  if (estado.tone !== 'online' && estado.tone !== 'offline') {
    return <span className={s.vivoHueco} aria-hidden="true" />;
  }
  return (
    <span className={s.vivo} title={estado.detail}>
      <V4Live on={estado.tone === 'online'} />
    </span>
  );
}

function Campana({ token, role }: { token: string | null; role: string | null }) {
  const { alerts, enabled, total, urgent } = useAvisos(token, role);
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierta) return;
    const afuera = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierta(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierta(false);
    };
    document.addEventListener('mousedown', afuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', afuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierta]);

  if (!enabled) return null;
  return (
    <div className={s.campanaCaja} ref={caja}>
      <button
        type="button"
        className={s.campana}
        aria-label={total > 0 ? `Avisos: ${total} piden acción` : 'Avisos: nada pendiente'}
        aria-expanded={abierta}
        aria-haspopup="dialog"
        onClick={() => setAbierta((v) => !v)}
      >
        <V4Icon name="bell" size={20} />
        {total > 0 ? (
          <i
            className={urgent ? s.campanaNum : `${s.campanaNum} ${s.campanaAviso}`}
            aria-hidden="true"
          >
            {total > 99 ? '99+' : total}
          </i>
        ) : null}
      </button>
      {abierta ? (
        <div className={s.campanaHoja} role="dialog" aria-label="Avisos">
          <p className={s.grupoTitulo}>Piden acción</p>
          {alerts && alerts.length > 0 ? (
            <ul>
              {alerts.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className={s.campanaFila} onClick={() => setAbierta(false)}>
                    <span
                      className={a.tone === 'danger' ? s.puntoRojo : s.puntoAmbar}
                      aria-hidden="true"
                    />
                    <span className={s.campanaTexto}>{a.label}</span>
                    <b>{a.count}</b>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.campanaVacia}>
              {alerts ? 'Todo en orden. Nada pide acción.' : 'Revisando…'}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Lee una media query del navegador (falso en el servidor y en el primer pintado; se corrige al montar). */
function useMedia(consulta: string): boolean {
  const [coincide, setCoincide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const leer = () => setCoincide(mq.matches);
    leer();
    mq.addEventListener('change', leer);
    return () => mq.removeEventListener('change', leer);
  }, [consulta]);
  return coincide;
}

/**
 * En teléfono y tablet el menú es una hoja que se abre desde la barra de abajo: cerrada no debe seguir en la página
 * con una veintena de enlaces ocultos (ni para lectores de pantalla ni en el orden de tabulación, ni para quien
 * cuente los módulos «escondidos»). Se monta al abrir y se quita en el mismo instante en que se cierra (el velo ya
 * se va igual). En escritorio es la barra lateral y no se desmonta.
 */
function useMenuMontado(abierto: boolean): boolean {
  const angosto = useMedia('(max-width: 1100px)');
  return abierto || !angosto;
}

/**
 * En el teléfono la barra superior solo dice el título de la pantalla cuando el h1 grande de la página ya salió
 * de la vista; antes lo repetiría justo debajo. Sin h1 en la página, el título queda siempre.
 */
/** `arriba`: cuántos px de arriba tapa la barra; el título cuenta como fuera cuando queda detrás de ella. */
export function useTituloVisible(arriba = 64): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const main = document.getElementById('contenido-frame');
    if (!main) return;
    let io: IntersectionObserver | null = null;
    let actual: Element | null | undefined;
    const enlazar = () => {
      const h1 = main.querySelector('h1');
      if (h1 === actual) return;
      actual = h1;
      io?.disconnect();
      io = null;
      if (!h1) {
        setVisible(true);
        return;
      }
      io = new IntersectionObserver(([e]) => setVisible(!e!.isIntersecting), {
        rootMargin: `-${arriba}px 0px 0px 0px`,
      });
      io.observe(h1);
    };
    enlazar();
    const mo = new MutationObserver(enlazar);
    mo.observe(main, { childList: true, subtree: true });
    return () => {
      io?.disconnect();
      mo.disconnect();
    };
  }, [arriba]);
  return visible;
}

/** Barra del teléfono como la maqueta: Inicio, Eventos, Taquilla y Ventas (las que el rol tenga) y luego las demás. */
const PRIMERAS_TEL = ['inicio', 'eventos', 'taquilla', 'ordenes'];
function tabsTelefono(sections: IndexSection[]): IndexSection[] {
  const primero = PRIMERAS_TEL.flatMap((id) => sections.filter((g) => g.id === id));
  const resto = sections.filter((g) => !PRIMERAS_TEL.includes(g.id));
  return [...primero, ...resto].slice(0, 4);
}

export function MarcoV5(p: MarcoV5Props) {
  const tituloVisible = useTituloVisible();
  const menuMontado = useMenuMontado(p.menuOpen);
  // Tablet y teléfono acostado (721–1100 px): caben todos los módulos en la barra de abajo, cada uno a un toque.
  const barraAncha = useMedia('(min-width: 721px) and (max-width: 1100px)');
  const { tema, alternar } = useTemaV5();
  const org = useNombreOrganizacion(p.token, p.organizationId);
  const [buscaMovil, setBuscaMovil] = useState(false);
  const tabs = barraAncha ? p.sections : tabsTelefono(p.sections);
  const masActivo =
    p.menuOpen || (Boolean(p.activeSection) && !tabs.some((g) => g.id === p.activeSection));

  // Con la hoja del menú abierta en el teléfono, la página de atrás no se desplaza.
  useEffect(() => {
    if (!p.menuOpen) return;
    return bloquearScroll();
  }, [p.menuOpen]);

  const grupos = (['Pantallas', 'Eventos', 'Órdenes'] as const)
    .map((g) => ({ g, filas: p.hits.filter((h) => h.group === g) }))
    .filter((x) => x.filas.length > 0);

  return (
    <TemaContext.Provider value={tema}>
      <V4Root theme={tema} className={s.marco} data-marco-v5="">
        <a className={s.saltar} href="#contenido-frame">
          Saltar al contenido
        </a>
        {menuMontado ? (
          <nav
            id="menu-principal"
            className={p.menuOpen ? `${s.menu} ${s.menuAbierto}` : s.menu}
            aria-label="Menú principal"
          >
            <div className={s.marca}>
              <Link href="/dashboard" aria-label="Black Ticket, inicio" className={s.marcaLink}>
                <V4Logo size={32} />
              </Link>
              <button
                type="button"
                className={s.cerrarMenu}
                aria-label="Cerrar menú"
                onClick={() => p.onMenu(false)}
              >
                <V4Icon name="x" size={20} />
              </button>
            </div>

            <div className={s.org} title={org ?? undefined}>
              <span className={s.orgAv} aria-hidden="true">
                {(org ?? 'B').slice(0, 1).toUpperCase()}
              </span>
              <span className={s.orgTexto}>
                <b>{org ?? 'Black Ticket'}</b>
                <span>{org ? 'Organizador' : 'Panel'}</span>
              </span>
            </div>

            <div className={s.navCaja} data-scroll-y>
              {p.sections.length > 0 ? (
                <ul className={s.nav}>
                  {p.sections.map((g) => {
                    const abierto = g.id === p.activeSection;
                    const primero = g.items[0]!;
                    return (
                      <li key={g.id}>
                        <Link
                          href={primero.href}
                          className={abierto ? `${s.ni} ${s.niOn}` : s.ni}
                          aria-current={abierto && !p.eventId ? 'true' : undefined}
                        >
                          <IconoModulo id={moduloDeSeccion(g.id)} size={28} />
                          <span className={s.niTexto}>{g.label}</span>
                        </Link>
                        {abierto && g.items.length > 1 && !p.eventId ? (
                          <ul className={s.sub} aria-label={`Pantallas de ${g.label}`}>
                            {g.items.map((it) => {
                              const on = it.id === p.marked;
                              return (
                                <li key={it.id}>
                                  <Link
                                    href={it.href}
                                    className={on ? s.subOn : undefined}
                                    aria-current={on ? 'page' : undefined}
                                  >
                                    {it.label}
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={s.sinMenu}>
                  Tu rol no incluye pantallas del panel. Pide acceso a quien administra tu
                  organización.
                </p>
              )}

              <div className={s.extras}>
                {p.dayHref ? (
                  <V4Button as={Link} href={p.dayHref} variant="primary" block>
                    <V4Icon name="lightning" size={18} weight="fill" />
                    Modo día del evento
                  </V4Button>
                ) : null}
                {p.canExport ? (
                  <V4Button as={Link} href="/reports" variant="secondary" block>
                    <V4Icon name="export" size={18} />
                    Exportar
                  </V4Button>
                ) : null}
                <V4Button variant="soft" block onClick={alternar}>
                  <V4Icon name={tema === 'dark' ? 'sun' : 'moon'} size={18} />
                  {tema === 'dark' ? 'Tema claro' : 'Tema oscuro'}
                </V4Button>
              </div>
            </div>

            <div className={s.usuario}>
              <span className={s.usuarioAv} aria-hidden="true">
                {p.iniciales}
              </span>
              <span className={s.usuarioTexto}>
                <b title={p.correo ?? undefined}>{p.nombre ?? 'Sesión activa'}</b>
                <span title={p.rolNombre}>{p.rolNombre}</span>
              </span>
              <button type="button" className={s.salir} onClick={p.onSalir}>
                Salir
              </button>
            </div>
          </nav>
        ) : null}

        {p.menuOpen ? (
          <button
            type="button"
            className={s.velo}
            aria-label="Cerrar menú"
            onClick={() => p.onMenu(false)}
          />
        ) : null}

        <div className={s.lado}>
          <header className={s.barra}>
            <button
              type="button"
              className={s.buscaMovil}
              aria-label="Buscar"
              aria-expanded={buscaMovil}
              onClick={() => {
                // Safari de iPhone solo abre el teclado si el foco llega dentro del mismo toque: con un setTimeout el
                // campo quedaba abierto encima de la barra, sin foco, y nunca se cerraba. El campo ya está en la
                // página (oculto arriba), así que el foco entra de inmediato.
                setBuscaMovil(true);
                p.searchRef.current?.focus();
              }}
            >
              <V4Icon name="magnifying-glass" size={20} />
            </button>
            <h2
              className={tituloVisible ? `${s.titulo} ${s.tituloOn}` : s.titulo}
              aria-hidden={tituloVisible ? undefined : true}
            >
              {p.titulo}
            </h2>
            <div className={s.cmdk} role="search" data-abierto={buscaMovil ? 'true' : undefined}>
              <V4Icon name="magnifying-glass" size={18} />
              <input
                ref={p.searchRef}
                id="indice-buscar"
                type="search"
                className={s.cmdkInput}
                aria-label="Buscar un evento, una orden o una pantalla"
                placeholder="Busca un evento, una orden o una pantalla"
                value={p.query}
                autoComplete="off"
                onFocus={() => {
                  setBuscaMovil(true);
                  p.onSearchOpen(true);
                }}
                onBlur={() =>
                  window.setTimeout(() => {
                    p.onSearchOpen(false);
                    setBuscaMovil(false);
                  }, 150)
                }
                onChange={(e) => {
                  p.onQuery(e.target.value);
                  p.onSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    p.onEnter();
                  } else if (e.key === 'Escape') {
                    e.currentTarget.blur();
                  }
                }}
              />
              {p.query === '' ? (
                <span className={s.cmdkAtajo}>
                  <V4Kbd>Ctrl K</V4Kbd>
                </span>
              ) : null}
              {p.searchOpen && (p.hits.length > 0 || p.searching) ? (
                <div className={s.resultados} role="listbox" aria-label="Resultados">
                  {grupos.map(({ g, filas }) => (
                    <div key={g}>
                      <p className={s.grupoTitulo}>{g}</p>
                      <ul>
                        {filas.map((h) => (
                          <li key={h.key}>
                            <Link
                              href={h.href}
                              className={s.resultado}
                              onClick={() => p.onQuery('')}
                            >
                              <span className={s.resultadoTexto}>{h.label}</span>
                              <span className={s.resultadoMeta}>{h.meta}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {p.searching ? (
                    <p className={s.grupoTitulo} role="status">
                      Buscando órdenes…
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className={s.derecha}>
              <Conexion />
              <Campana token={p.token} role={p.role} />
              <button
                type="button"
                className={`${s.campana} ${s.soloEscritorio}`}
                onClick={alternar}
                aria-label={tema === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
                title={tema === 'dark' ? 'Tema claro' : 'Tema oscuro'}
              >
                <V4Icon name={tema === 'dark' ? 'sun' : 'moon'} size={20} />
              </button>
              {p.canExport ? (
                <V4Button as={Link} href="/reports" variant="secondary" className={s.soloAncho}>
                  Exportar
                </V4Button>
              ) : null}
              {p.dayHref ? (
                <V4Button
                  as={Link}
                  href={p.dayHref}
                  variant="secondary"
                  className={s.dia}
                  aria-label="Modo día del evento"
                >
                  <V4Icon name="lightning" size={18} weight="fill" />
                  <span className={s.diaTexto}>Modo día del evento</span>
                </V4Button>
              ) : null}
            </div>
          </header>

          <div id="contenido-frame" className={s.pagina}>
            {p.bloqueado ? (
              <V4State
                title="No tienes acceso a esta pantalla"
                icon="lock-simple"
                action={
                  <V4Button as={Link} href={p.bloqueado.href} variant="secondary">
                    Ir al inicio
                  </V4Button>
                }
              >
                Pídelo a quien administra tu organización.
              </V4State>
            ) : (
              p.children
            )}
          </div>
        </div>

        {p.sections.length > 0 ? (
          <nav
            className={barraAncha ? `${s.tabs} ${s.tabsAncha}` : s.tabs}
            style={{ '--tabs': tabs.length + 1 } as CSSProperties}
            aria-label="Módulos"
          >
            {tabs.map((g) => {
              const on = g.id === p.activeSection && !p.menuOpen;
              return (
                <Link
                  key={g.id}
                  href={g.items[0]!.href}
                  className={on ? `${s.tab} ${s.tabOn}` : s.tab}
                  aria-current={on ? 'page' : undefined}
                >
                  <IconoModulo id={moduloDeSeccion(g.id)} size={30} />
                  <span>{ETIQUETA_BARRA[g.id] ?? g.label.split(' ')[0]}</span>
                </Link>
              );
            })}
            <button
              type="button"
              className={masActivo ? `${s.tab} ${s.tabOn}` : s.tab}
              aria-expanded={p.menuOpen}
              aria-controls="menu-principal"
              onClick={() => p.onMenu(!p.menuOpen)}
            >
              <IconoModulo id="mas" size={30} />
              <span>{barraAncha ? 'Menú' : 'Más'}</span>
            </button>
          </nav>
        ) : null}
      </V4Root>
    </TemaContext.Provider>
  );
}
