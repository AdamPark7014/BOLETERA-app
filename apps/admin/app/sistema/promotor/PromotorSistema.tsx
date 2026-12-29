'use client';

/**
 * El promotor en el sistema único: el mismo marco y colores del panel, pero con sus módulos y nada más. Solo ve los
 * eventos que le dieron; sin cargo por servicio ni comisión, porque la API no se los manda.
 */
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BlackTicketRoot } from '@boletera/ui';
import {
  Cabecera,
  Estado,
  Glifo,
  Icono3D,
  Marco,
  type ItemNav,
  type NombreGlifo,
} from '@boletera/ui/src/sistema';
import {
  EventNumbers,
  formatEventDate,
  type NumbersModule,
} from '@/components/event-numbers/EventNumbers';
import { SalesMatrix } from '@/components/event-numbers/SalesMatrix';
import { Statement } from '@/components/event-numbers/Statement';
import { useConnectionStatus } from '@/components/shell/use-connection-status';
import type { EventNumbers as Numeros, PortalEvent } from '@/lib/promoter-api';
import { WEB_URL } from '@/lib/web-url';
import { faltaPorDia } from '../_panel/falta-por-dia';
import { EventoArte } from '../../(platform)/_listas/EventoArte';
import { ListaRoot } from '../../(platform)/_listas/ListaRoot';
import { AccesosVista } from '../../(platform)/salas/_v5/AccesosVista';
import { SalaHilos } from '../../(platform)/salas/_v5/SalaPantalla';
import { useTemaV5 } from '../../(platform)/_v5/useTemaV5';
import frame from '../../(platform)/events/_ticket/frame.module.scss';
import { usePortal } from '../../promotor/usePortal';
import { EnPanelNuevo } from '../_panel/contexto';
import { personaDe } from '../_panel/navegacion';
import '../_panel/panel.scss';
import '../_panel/color.scss';
import s from './promotor-sistema.module.scss';

type Modulo = NumbersModule | 'sala' | 'accesos' | 'mas';

const MODULOS: readonly {
  id: Exclude<Modulo, 'mas'>;
  texto: string;
  corto?: string;
  nota: string;
  glifo: NombreGlifo;
  icono: string;
  /** En el teléfono caben cuatro y «Módulos»; los demás se abren desde ahí. */
  enBarra?: true;
}[] = [
  {
    id: 'resumen',
    texto: 'Resumen',
    nota: 'Todo de un vistazo',
    glifo: 'house',
    icono: 'eventos',
    enBarra: true,
  },
  {
    id: 'ventas',
    texto: 'Ventas',
    nota: 'Por zona, canal y día',
    glifo: 'receipt',
    icono: 'ordenes',
    enBarra: true,
  },
  {
    id: 'zonas',
    texto: 'Zonas',
    nota: 'Qué queda por vender',
    glifo: 'map-pin',
    icono: 'recintos',
    enBarra: true,
  },
  {
    id: 'aforo',
    texto: 'Aforo y entradas',
    corto: 'Aforo',
    nota: 'Lleno y quién ya entró',
    glifo: 'door-open',
    icono: 'aforo',
    enBarra: true,
  },
  {
    id: 'reportes',
    texto: 'Reportes',
    nota: 'Estado de cuenta y ventas',
    glifo: 'chart-bar',
    icono: 'reportes',
  },
  {
    id: 'sala',
    texto: 'Sala',
    nota: 'Mensajes con Black Ticket',
    glifo: 'envelope-simple',
    icono: 'mensajes',
  },
  {
    id: 'accesos',
    texto: 'Accesos',
    nota: 'Sucursales y contraseñas',
    glifo: 'users-three',
    icono: 'equipo',
  },
];

export function PromotorSistema() {
  const portal = usePortal();
  const { session, token, events, eventId, current, numbers, error } = portal;
  const { tema, alternar } = useTemaV5();
  const conexion = useConnectionStatus();
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);

  const activo = MODULOS.find((m) => m.id === portal.modulo);
  const modulo: Modulo = portal.modulo === 'mas' ? 'mas' : (activo?.id ?? 'resumen');
  const pantalla = activo ?? MODULOS[0]!;
  const icono = modulo === 'mas' ? 'mas' : pantalla.icono;
  const href = (m: string) =>
    `/promotor?m=${m}${eventId ? `&e=${encodeURIComponent(eventId)}` : ''}`;
  const items: ItemNav[] = [
    ...MODULOS.map((m) => ({
      href: href(m.id),
      texto: m.corto ?? m.texto,
      glifo: m.glifo,
      icono: m.icono,
      activo: m.id === modulo,
      soloLateral: !m.enBarra,
    })),
    {
      href: href('mas'),
      texto: 'Módulos',
      glifo: 'squares-four',
      icono: 'mas',
      // En el teléfono los que no caben en la barra viven aquí: queda encendido mientras se ven.
      activo: modulo === 'mas' || !pantalla.enBarra,
    },
  ];
  const persona = {
    ...personaDe(session.user, session.role),
    href: href('mas'),
  };
  const oscuro = tema === 'dark';

  let cuerpo;
  if (events && events.length === 0) {
    cuerpo = (
      <Estado glifo="calendar-star" titulo="Todavía no tienes un evento">
        Pide a Black Ticket que te dé acceso al tuyo.
      </Estado>
    );
  } else if (modulo === 'mas') {
    cuerpo = (
      <ul className="mods">
        {MODULOS.map((m) => (
          <li key={m.id}>
            <Link href={href(m.id)} className={`card mod m-${m.icono}`} data-sobre-mod="">
              <Icono3D id={m.icono} tam={64} />
              <span className="tx">
                <b className="tt">{m.texto}</b>
                <span className="extra">{m.nota}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  } else if (modulo === 'sala' && token && eventId) {
    cuerpo = (
      <div data-v4-suelto="" className={s.suelto}>
        <ListaRoot label="Sala">
          <SalaHilos key={eventId} token={token} eventId={eventId} />
        </ListaRoot>
      </div>
    );
  } else if (modulo === 'accesos' && token) {
    cuerpo = (
      <div data-v4-suelto="" className={s.suelto}>
        <ListaRoot label="Accesos">
          <AccesosVista token={token} />
        </ListaRoot>
      </div>
    );
  } else if (numbers && token && eventId) {
    cuerpo = (
      <div className={s.numeros}>
        <EventNumbers
          numbers={numbers}
          module={modulo as NumbersModule}
          onDownload={() => void portal.download()}
          downloading={portal.downloading}
        />
        {modulo === 'ventas' ? (
          <SalesMatrix token={token} eventId={eventId} numbers={numbers} />
        ) : null}
        {modulo === 'reportes' ? <Statement token={token} eventId={eventId} /> : null}
      </div>
    );
  } else if (!error) {
    cuerpo = (
      <div className="esqueleto" aria-busy="true" aria-label="Cargando">
        <div className="card hueso" />
        <div className="card hueso" />
      </div>
    );
  }

  return (
    <EnPanelNuevo.Provider value>
      <Marco
        tema={oscuro ? 'oscuro' : 'claro'}
        items={items}
        persona={persona}
        Link={Link}
        clase={`panel p-mas ${s.promotor} m-${icono}`}
      >
        <Cabecera
          titulo={modulo === 'mas' ? 'Módulos' : pantalla.texto}
          sub={modulo === 'mas' ? undefined : pantalla.nota}
        />
        {montado && conexion.tone === 'offline' ? (
          <div className="aviso" role="status">
            <Glifo nombre="wifi-slash" peso="bold" tam={20} />
            <span>
              <b>Sin conexión</b>
              <span>Lo que ves puede estar atrasado.</span>
            </span>
          </div>
        ) : null}
        {current && modulo !== 'accesos' ? (
          <EventoActual
            actual={current}
            eventos={events ?? []}
            onElegir={(id) => portal.go({ e: id })}
          />
        ) : null}
        {error ? (
          <div className="aviso" role="alert">
            <Glifo nombre="warning-circle" peso="bold" tam={20} />
            <span>
              <b>{error}</b>
            </span>
            <button type="button" className="btn lin" onClick={portal.load}>
              Reintentar
            </button>
          </div>
        ) : null}
        {/* Fuera del lienzo: ahí los colores son los del panel de siempre. */}
        {modulo === 'resumen' && numbers ? <Siguiente n={numbers} /> : null}
        {modulo === 'mas' || modulo === 'sala' || modulo === 'accesos' ? (
          cuerpo
        ) : (
          <BlackTicketRoot
            density="admin"
            className={`${frame.root} ${oscuro ? '' : frame.claro} ${s.lienzo}`}
          >
            {cuerpo}
          </BlackTicketRoot>
        )}
        {modulo === 'mas' ? (
          <section className="card perfil">
            <span className="av g64" aria-hidden="true">
              {persona.iniciales}
            </span>
            <span className="tx">
              <b className="tt">{persona.nombre}</b>
              <span className="sub">{persona.puesto}</span>
            </span>
            <button
              type="button"
              className="circ"
              aria-label={oscuro ? 'Usar tema claro' : 'Usar tema oscuro'}
              onClick={alternar}
            >
              <Glifo nombre={oscuro ? 'sun' : 'moon'} tam={20} />
            </button>
            <button
              type="button"
              className="btn lin salir"
              aria-label="Salir"
              onClick={() => void portal.salir()}
            >
              <Glifo nombre="sign-out" tam={20} />
              <span>Salir</span>
            </button>
          </section>
        ) : null}
      </Marco>
    </EnPanelNuevo.Provider>
  );
}

const A_LA_VENTA = new Set(['SCHEDULED', 'LIVE']);

/** Lo que sigue para el promotor: cuánto tiene que vender al día para llenar y el enlace para lograrlo. */
function Siguiente({ n }: { n: Numeros }) {
  const [copiado, setCopiado] = useState<'si' | 'no' | null>(null);
  const falta = faltaPorDia(n);
  if (!falta || !A_LA_VENTA.has(n.event.status)) return null;
  const enlace = `${WEB_URL}/events/${n.event.slug}`;
  const num = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: v < 10 ? 1 : 0 });
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado('si');
    } catch {
      setCopiado('no');
    }
  };
  return (
    <section className={`card ${s.siguiente}`} aria-label="Lo que sigue">
      <div className={s.siguienteTexto}>
        <span>
          Lo que sigue ·{' '}
          {falta.dias === 0
            ? 'es hoy'
            : falta.dias === 1
              ? 'falta 1 día'
              : `faltan ${num(falta.dias)} días`}
        </span>
        <b>
          {falta.ritmo <= 0
            ? 'Esta semana no has vendido boletos'
            : falta.ritmo >= falta.porDia
              ? 'A este ritmo llenas'
              : `A este ritmo llegas a ${num(falta.llegas)} de ${num(n.totals.capacity)} boletos`}
        </b>
        <span>
          {falta.ritmo > 0 ? `Vendes ${num(falta.ritmo)} al día. ` : ''}
          {`Quedan ${num(n.totals.available)} por vender: serían ${num(falta.porDia)} ${falta.dias === 0 ? 'hoy' : 'al día'} para llenar. Comparte tu enlace.`}
        </span>
      </div>
      <div className={s.siguienteBotones}>
        <button type="button" className="btn pri" onClick={() => void copiar()}>
          {copiado === 'si' ? 'Enlace copiado' : 'Copiar enlace'}
        </button>
        <a className="btn lin" href={enlace} target="_blank" rel="noreferrer">
          Ver mi evento
        </a>
      </div>
      <p className={s.siguienteAviso} role="status">
        {copiado === 'no' ? `No se pudo copiar. El enlace es ${enlace}` : ''}
      </p>
    </section>
  );
}

const cuandoYDonde = (e: PortalEvent) =>
  `${formatEventDate(e.startsAt)}${e.venue ? ` · ${e.venue.name}, ${e.venue.city}` : ''}`;

/** De qué evento son las cifras, siempre arriba; con varios, tocarlo abre la lista para cambiar. */
function EventoActual({
  actual,
  eventos,
  onElegir,
}: {
  actual: PortalEvent;
  eventos: PortalEvent[];
  onElegir: (id: string) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const varios = eventos.length > 1;

  useEffect(() => {
    if (!abierta) return undefined;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setAbierta(false);
      boton.current?.focus();
    };
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierta(false);
    };
    window.addEventListener('keydown', tecla);
    window.addEventListener('pointerdown', fuera);
    return () => {
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('pointerdown', fuera);
    };
  }, [abierta]);

  const dentro = (e: PortalEvent) => (
    <>
      <span className={s.arte}>
        <EventoArte imagen={e.image} variante="card" sizes="56px" ancho={56} />
      </span>
      <span className={s.texto}>
        <b>{e.title}</b>
        <span>{cuandoYDonde(e)}</span>
      </span>
    </>
  );

  return (
    <div className={s.selector} ref={caja}>
      {varios ? (
        <button
          ref={boton}
          type="button"
          className={`card ${s.evento}`}
          aria-expanded={abierta}
          onClick={() => setAbierta((v) => !v)}
        >
          {dentro(actual)}
          <span className={s.cambiar}>
            <span>Cambiar</span>
            <Glifo nombre="caret-down" peso="bold" tam={16} />
          </span>
        </button>
      ) : (
        <div className={`card ${s.evento}`}>{dentro(actual)}</div>
      )}
      {abierta ? (
        <ul className={`card ${s.lista}`} aria-label="Tus eventos">
          {[...eventos]
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
            .map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  aria-current={e.id === actual.id ? 'true' : undefined}
                  onClick={() => {
                    setAbierta(false);
                    boton.current?.focus();
                    if (e.id !== actual.id) onElegir(e.id);
                  }}
                >
                  {dentro(e)}
                  {e.id === actual.id ? <Glifo nombre="check-circle" peso="fill" tam={24} /> : null}
                </button>
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}
