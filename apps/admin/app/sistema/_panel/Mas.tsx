'use client';

/**
 * «Más» del sistema único (dibujo su8-6-mas): quién soy, las cajas abiertas, los módulos con su dato vivo y,
 * debajo, el resto de las pantallas del catálogo de siempre (ninguna ruta actual se queda sin entrada).
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatTicketAmount } from '@boletera/ui';
import { Cabecera, Estado, Glifo, Icono3D } from '@boletera/ui/src/sistema';
import { adminApi } from '@/lib/api';
import { hasCapability, type Capability } from '@/lib/permissions';
import { useSession } from '@/lib/use-session';
import { leerResumen } from '../../(platform)/crm/_v5/clientes';
import { leerAbonos } from '../../(platform)/season/_v5/abonos';
import { leerLiquidaciones, resumir } from '../../(platform)/payouts/_v5/liquidaciones';
import { leerPersonas } from '../../(platform)/staff/_v5/equipo';
import type { ContextoPanel } from './Armazon';
import { iconoDeRuta } from './color';
import { abre, escaneaAqui, seccionesDe } from './modulos';

type Dato = { cifra: string; unidad: string; extra?: string };

type Tarjeta = {
  id: string;
  titulo: string;
  href: string;
  icono: string;
  /** Permiso que la abre cuando su pantalla no es un módulo. */
  cap: Capability;
  /** Ya está en la barra lateral: donde hay ancho no se repite. */
  enBarra?: true;
  /** Texto fijo cuando no hay cifra que pedir. */
  nota: string;
  /** `null`: no hay nada que contar; se dice para qué es en vez de un cero gigante. */
  pide?: (token: string, orgId: string) => Promise<Dato | null>;
};

const ENTERO = new Intl.NumberFormat('es-MX');
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

const DIA = 86_400_000;

const TARJETAS: readonly Tarjeta[] = [
  {
    id: 'clientes',
    titulo: 'Clientes',
    href: '/crm',
    enBarra: true,
    icono: 'compradores',
    cap: 'marketing.manage',
    nota: 'Compradores y segmentos',
    pide: async (token) => {
      const r = leerResumen(await adminApi<unknown>('/admin/customers/overview?days=30', token));
      if (!r) throw new Error('sin resumen');
      return {
        cifra: ENTERO.format(r.clientes),
        unidad: plural(r.clientes, 'cliente', 'clientes'),
        extra: `${ENTERO.format(r.activos)} con compra en 30 días`,
      };
    },
  },
  {
    id: 'reportes',
    titulo: 'Reportes',
    href: '/reports',
    enBarra: true,
    icono: 'reportes',
    cap: 'reports.view',
    nota: 'Ventas por evento y canal',
    pide: async (token) => {
      const hoy = rec(rec(await adminApi<unknown>('/metrics/today', token)).today);
      const monto = Number(hoy.amount);
      const ordenes = Number(hoy.orders) || 0;
      if (!Number.isFinite(monto)) throw new Error('sin cifra');
      if (monto === 0 && ordenes === 0) return null;
      return {
        cifra: formatTicketAmount(monto),
        unidad: 'cobrado hoy',
        extra: `${ENTERO.format(ordenes)} ${plural(ordenes, 'venta', 'ventas')}`,
      };
    },
  },
  {
    id: 'recintos',
    titulo: 'Recintos',
    href: '/venues',
    enBarra: true,
    icono: 'recintos',
    cap: 'venues.view',
    nota: 'Recintos y planos',
    pide: async (token) => {
      const n = lista(await adminApi<unknown>('/admin/venues', token)).length;
      return { cifra: ENTERO.format(n), unidad: plural(n, 'recinto', 'recintos') };
    },
  },
  {
    id: 'equipo',
    titulo: 'Equipo',
    href: '/staff',
    icono: 'equipo',
    cap: 'team.view',
    nota: 'Personas y permisos',
    pide: async (token, orgId) => {
      const personas = leerPersonas(
        await adminApi<unknown>(`/organization/${orgId}/team`, token)
      ).filter((p) => p.activa);
      return {
        cifra: ENTERO.format(personas.length),
        unidad: plural(personas.length, 'persona activa', 'personas activas'),
      };
    },
  },
  {
    id: 'cajas',
    titulo: 'Cajas',
    href: '/taquilla',
    icono: 'taquilla',
    cap: 'reports.view',
    nota: 'Turnos y cortes de caja',
    pide: async (token, orgId) => {
      const abiertas = lista(
        await adminApi<unknown>(`/taquilla/sessions/open?organizationId=${orgId}`, token)
      ).map(rec);
      const inicio = Math.min(
        ...abiertas.map((c) => Date.parse(String(c.startedAt))).filter(Boolean)
      );
      const dias = Number.isFinite(inicio) ? Math.floor((Date.now() - inicio) / DIA) : 0;
      return {
        cifra: ENTERO.format(abiertas.length),
        unidad: plural(abiertas.length, 'caja abierta', 'cajas abiertas'),
        extra:
          dias >= 1
            ? `La más vieja, hace ${ENTERO.format(dias)} ${plural(dias, 'día', 'días')}`
            : undefined,
      };
    },
  },
  {
    id: 'liquidaciones',
    titulo: 'Liquidaciones',
    href: '/payouts',
    icono: 'liquidaciones',
    cap: 'payouts.view',
    nota: 'Lo que se deposita a cada organizador',
    pide: async (token) => {
      const r = resumir(leerLiquidaciones(await adminApi<unknown>('/admin/payouts', token)));
      if (r.variasMonedas) throw new Error('varias monedas');
      if (r.porPagar === 0 && !r.abiertas) return null;
      return {
        cifra: formatTicketAmount(r.porPagar),
        unidad: 'por depositar',
        extra: r.abiertas
          ? `${ENTERO.format(r.abiertas)} ${plural(r.abiertas, 'liquidación abierta', 'liquidaciones abiertas')}`
          : undefined,
      };
    },
  },
  {
    id: 'abonos',
    titulo: 'Abonos',
    href: '/season',
    icono: 'abonos',
    cap: 'marketing.manage',
    nota: 'Temporada',
    pide: async (token, orgId) => {
      const activos = leerAbonos(await adminApi<unknown>(`/season/org/${orgId}`, token)).filter(
        (a) => a.activo
      ).length;
      return {
        cifra: ENTERO.format(activos),
        unidad: plural(activos, 'abono activo', 'abonos activos'),
      };
    },
  },
];

/** Nombres de la cuadrícula cuando el del catálogo no cabe en una ficha (el guion solo sale si hace falta). */
const CORTO: Readonly<Record<string, string>> = {
  '/dashboard': 'Hoy',
  '/events': 'Eventos',
  '/orders': 'Ventas',
  '/automations': 'Automatizar',
  '/campaigns': 'Campañas',
  '/clientes': 'Mensajes',
  '/analytics': 'Por evento',
  '/dinero/cargos': 'Cargos',
  '/lo-tuyo': 'Pendientes',
  '/maps': 'Planos',
  '/settings/content': 'Contenido del sitio',
  '/settings/organization': 'Ajustes',
  '/platform/control': 'Plataforma',
  '/compradores': 'Compra\u00addores',
  '/staff': 'Equipo',
  '/taquilla': 'Cajas',
};

/** Los grupos del catálogo, juntos por lo que se viene a hacer. */
const GRUPOS: readonly { titulo: string; de: readonly string[] }[] = [
  { titulo: 'Tu día', de: ['inicio'] },
  { titulo: 'Eventos y recintos', de: ['eventos', 'recintos'] },
  { titulo: 'Clientes', de: ['ordenes'] },
  { titulo: 'Dinero', de: ['taquilla', 'finanzas'] },
  { titulo: 'Promoción', de: ['mercadotecnia'] },
  { titulo: 'Empresa', de: ['equipo'] },
];

const llano = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u00ad]/g, '')
    .toLowerCase();

const PUERTAS = { id: 'puertas', label: 'Puertas', href: '/access-control' };

export function Mas({ panel }: { panel: ContextoPanel }) {
  const { role, persona, token, modulos } = panel;
  const { organizationId } = useSession();
  // El nombre de la organización, si el rol puede leerlo; si no, el encabezado va sin renglón.
  const organizacion = useQuery({
    queryKey: ['sistema-mas', 'organizacion', organizationId],
    queryFn: async () => {
      const o = await adminApi<{ name?: unknown }>(`/organization/${organizationId}`, token!, {
        silent: true,
      });
      return typeof o.name === 'string' ? o.name : null;
    },
    enabled: Boolean(token && organizationId),
    retry: false,
  });
  // Quien solo tiene la puerta conserva su botón; quien administra ve «Puertas», donde se configuran.
  const puerta = escaneaAqui(modulos) ? '/scanner' : null;
  const tarjetas = TARJETAS.filter((t) => abre(role, modulos, t.href, t.cap));
  // Con una sola fuera de la barra lateral (finanzas) se dejan todas: una ficha estirada a todo lo ancho queda hueca.
  const pocas = tarjetas.filter((t) => !t.enBarra).length < 2;
  // Lo que ya tiene tarjeta, pestaña o su propio botón no se repite.
  const conEntrada = new Set([
    ...tarjetas.map((t) => t.href),
    '/dashboard',
    '/events',
    '/events/new',
    '/orders',
  ]);
  const secciones = seccionesDe(role, modulos);
  // Quien no arma eventos viene a su dinero: ese grupo va primero.
  const orden = hasCapability(role, 'events.manage')
    ? GRUPOS
    : [...GRUPOS].sort((a, b) => Number(b.titulo === 'Dinero') - Number(a.titulo === 'Dinero'));
  const grupos = orden.map((g) => ({
    titulo: g.titulo,
    items: g.de.flatMap((id) => [
      ...(secciones.find((x) => x.id === id)?.items ?? []),
      ...(id === 'recintos' && hasCapability(role, 'safety.view') ? [PUERTAS] : []),
    ]),
  }));
  const [consulta, setConsulta] = useState('');
  const q = llano(consulta.trim());
  // Buscando salen todas las pantallas, también las que ya tienen tarjeta; sin buscar, nada se repite.
  const visibles = useMemo(
    () =>
      grupos
        .map((g) => ({
          ...g,
          items: g.items.filter((i) =>
            i.href === '/scanner'
              ? false
              : q
                ? llano(`${CORTO[i.href] ?? ''} ${i.label} ${g.titulo}`).includes(q)
                : !conEntrada.has(i.href)
          ),
        }))
        .filter((g) => g.items.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, role, modulos]
  );

  return (
    <>
      <Cabecera titulo="Módulos" sub={organizacion.data || undefined} />
      {panel.sinRed}
      {puerta ? (
        <Link href={puerta} className="btn lin">
          <Glifo nombre="door-open" tam={20} />
          Escanear boletos
        </Link>
      ) : null}
      <label className="campo-mod">
        <Glifo nombre="magnifying-glass" tam={20} />
        <input
          type="search"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Buscar un módulo"
          aria-label="Buscar un módulo"
          enterKeyHint="search"
          autoComplete="off"
        />
      </label>
      {q ? null : (
        <ul className="mods">
          {tarjetas.map((t) => (
            <li
              key={t.id}
              className={
                t.enBarra && !pocas ? `en-barra${t.id === 'reportes' ? ' en-pie' : ''}` : undefined
              }
            >
              <TarjetaModulo modulo={t} token={token} orgId={organizationId} />
            </li>
          ))}
        </ul>
      )}
      {visibles.length ? (
        <div className="grupos">
          {visibles.map((g) => (
            <section key={g.titulo} className="card" aria-label={g.titulo}>
              <h2>{g.titulo}</h2>
              <ul className="rejilla">
                {g.items.map((item) => (
                  <li key={item.id}>
                    <Link href={item.href} className={`acceso m-${iconoDeRuta(item.href)}`}>
                      <Icono3D id={iconoDeRuta(item.href)} tam={60} />
                      <span>{CORTO[item.href] ?? item.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : q ? (
        <Estado glifo="magnifying-glass" titulo="Ningún módulo con ese nombre">
          Prueba con otra palabra, por ejemplo «reembolsos».
        </Estado>
      ) : null}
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
          aria-label={panel.tema === 'oscuro' ? 'Usar tema claro' : 'Usar tema oscuro'}
          onClick={panel.cambiarTema}
        >
          <Glifo nombre={panel.tema === 'oscuro' ? 'sun' : 'moon'} tam={20} />
        </button>
        <button type="button" className="btn lin salir" aria-label="Salir" onClick={panel.salir}>
          <Glifo nombre="sign-out" tam={20} />
          <span>Salir</span>
        </button>
      </section>
    </>
  );
}

function TarjetaModulo({
  modulo: m,
  token,
  orgId,
}: {
  modulo: Tarjeta;
  token: string | null;
  orgId: string | null;
}) {
  const dato = useQuery({
    queryKey: ['sistema-mas', m.id, orgId],
    queryFn: () => m.pide!(token as string, orgId as string),
    enabled: Boolean(m.pide && token && orgId),
    retry: false,
    staleTime: 60_000,
  });
  return (
    <Link href={m.href} className={`card mod m-${m.icono}`} data-sobre-mod="">
      <Icono3D id={m.icono} tam={64} />
      <span className="tx">
        <b className="tt">{m.titulo}</b>
        {dato.data ? (
          <>
            <span className="dato">
              <b>{dato.data.cifra}</b> {dato.data.unidad}
            </span>
            {dato.data.extra ? <span className="extra">{dato.data.extra}</span> : null}
          </>
        ) : (
          // Mientras llega (o si el servidor no la da) se dice para qué es, nunca una cifra inventada.
          <span className="extra">{m.nota}</span>
        )}
      </span>
      <span className="ch">
        <Glifo nombre="caret-right" peso="bold" tam={16} />
      </span>
    </Link>
  );
}
