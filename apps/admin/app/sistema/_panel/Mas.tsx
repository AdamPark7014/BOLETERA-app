'use client';

/**
 * «Más» del sistema único (dibujo su8-6-mas): quién soy, las cajas abiertas, los módulos con su dato vivo y,
 * debajo, el resto de las pantallas del catálogo de siempre (ninguna ruta actual se queda sin entrada).
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatTicketAmount } from '@boletera/ui';
import { Cabecera, Glifo, Icono3D } from '@boletera/ui/src/sistema';
import { adminApi } from '@/lib/api';
import { hasCapability, type Capability } from '@/lib/permissions';
import { useCajasAbiertas } from '@/lib/queries/reports';
import { useSession } from '@/lib/use-session';
import { leerResumen } from '../../(platform)/crm/_v5/clientes';
import { leerAbonos } from '../../(platform)/season/_v5/abonos';
import { leerPersonas } from '../../(platform)/staff/_v5/equipo';
import type { ContextoPanel } from './Armazon';
import { glifoDeRuta, iconoDeRuta } from './color';
import { dinero, horaCorta } from './formatos';
import { abre, seccionesDe } from './modulos';

type Dato = { cifra: string; unidad: string; extra?: string };

type Tarjeta = {
  id: string;
  titulo: string;
  href: string;
  icono: string;
  /** Permiso que la abre cuando su pantalla no es un módulo. */
  cap: Capability;
  /** Texto fijo cuando no hay cifra que pedir. */
  nota: string;
  pide?: (token: string, orgId: string) => Promise<Dato>;
};

const ENTERO = new Intl.NumberFormat('es-MX');
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

const TARJETAS: readonly Tarjeta[] = [
  {
    id: 'clientes',
    titulo: 'Clientes',
    href: '/crm',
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
    icono: 'reportes',
    cap: 'reports.view',
    nota: 'Ventas por evento y canal',
    pide: async (token) => {
      const hoy = rec(rec(await adminApi<unknown>('/metrics/today', token)).today);
      const monto = Number(hoy.amount);
      const ordenes = Number(hoy.orders) || 0;
      if (!Number.isFinite(monto)) throw new Error('sin cifra');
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
    cap: 'org.manage',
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
    id: 'cuentas',
    titulo: 'Cuentas',
    href: '/payouts',
    icono: 'liquidaciones',
    cap: 'payouts.view',
    nota: 'Liquidaciones y conciliación',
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
  '/automations': 'Automati\u00adzaciones',
  '/campaigns': 'Campañas',
  '/clientes': 'Mensajes',
  '/dinero/cargos': 'Cargos',
  '/lo-tuyo': 'Pendientes',
  '/maps': 'Planos',
  '/settings/content': 'Sitio web',
  '/settings/organization': 'Ajustes',
  '/staff': 'Equipo',
  '/taquilla': 'Cajas',
};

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
  // El panel es de administración: escanear es del perfil de puerta. Aquí queda «Puertas», donde se configuran.
  // Quien solo tiene la puerta conserva su botón: es lo único que abre.
  const administra = modulos.has('admin.hoy');
  const puerta = !administra && modulos.has('puerta.escanear') ? '/scanner' : null;
  const tarjetas = TARJETAS.filter((t) => abre(role, modulos, t.href, t.cap));
  // Lo que ya tiene tarjeta, pestaña o su propio botón no se repite. Van juntas, en el orden del catálogo: así las
  // vecinas comparten color y no quedan tarjetas con un solo acceso.
  const conEntrada = new Set([
    ...tarjetas.map((t) => t.href),
    '/dashboard',
    '/events',
    '/events/new',
    '/orders',
    ...(administra || puerta ? ['/scanner'] : []),
  ]);
  const todos = seccionesDe(role, modulos).flatMap((g) => [
    ...g.items.filter((i) => !conEntrada.has(i.href)),
    ...(g.id === 'recintos' && hasCapability(role, 'safety.view') ? [PUERTAS] : []),
  ]);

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
      <ul className="mods">
        {tarjetas.map((t) => (
          <li key={t.id}>
            <TarjetaModulo modulo={t} token={token} orgId={organizationId} />
          </li>
        ))}
      </ul>
      {todos.length ? (
        <section aria-labelledby="mas-todos">
          <h2 id="mas-todos">Todos</h2>
          <ul className="card rejilla">
            {todos.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className={`acceso m-${iconoDeRuta(item.href)}`}>
                  <span className="ficha">
                    <Glifo nombre={glifoDeRuta(item.href)} peso="fill" tam={28} />
                  </span>
                  <span>{CORTO[item.href] ?? item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="dos-mas">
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
        {/* Las cajas de todos las ve quien supervisa: a quien la API se lo niega, la tarjeta no sale. */}
        {modulos.has('taquilla.vender') ? <CajasAbiertas orgId={organizationId} /> : null}
      </div>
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

/** Quién tiene caja abierta ahora y cuánto lleva vendido en su turno. */
function CajasAbiertas({ orgId }: { orgId: string | null }) {
  const cajas = useCajasAbiertas(orgId);
  if (!cajas.data) return null;
  if (cajas.data.length === 0) {
    return (
      <Link href="/taquilla" className="card caja-hoy">
        <span className="tx">
          <b className="tt">Ninguna caja abierta</b>
          <span>Cada cajero abre la suya en su perfil</span>
        </span>
        <span className="ch">
          <Glifo nombre="caret-right" peso="bold" tam={16} />
        </span>
      </Link>
    );
  }
  const [primera, ...otras] = cajas.data;
  const c = primera!;
  return (
    <Link href="/taquilla" className="card caja-hoy">
      <span className="tx">
        <b className="tt">
          {[c.terminalName || 'Caja', c.cashierName].filter(Boolean).join(' · ')}
        </b>
        <span>
          Turno abierto desde las {horaCorta(c.startedAt)}
          {otras.length ? ` · y ${otras.length} más` : ''}
        </span>
      </span>
      <span className="q">
        <span>Vendido</span>
        <b>{c.salesTotal == null ? '—' : dinero(c.salesTotal)}</b>
      </span>
      <span className="ch">
        <Glifo nombre="caret-right" peso="bold" tam={16} />
      </span>
    </Link>
  );
}
