'use client';

/**
 * Armazón de las pantallas del panel en el sistema único. Repite las guardas del panel de siempre (sesión,
 * promotor, rol sin panel, organización) y deja todas las pantallas actuales al alcance: barra, «Más» y la
 * búsqueda de siempre (Ctrl+K y «/»).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Estado, Glifo, Marco, type Persona } from '@boletera/ui/src/sistema';
import { NoPanelAccess } from '@/components/shell/NoPanelAccess';
import { useConnectionStatus } from '@/components/shell/use-connection-status';
import type { Modulo } from '@boletera/shared';
import { canAccessBackoffice } from '@/lib/permissions';
import { useSession } from '@/lib/use-session';
import { useTemaV5 } from '../../(platform)/_v5/useTemaV5';
import { Buscador } from './Buscador';
import { useModulos } from './modulos';
import { navegacionDe, personaDe, type Activa } from './navegacion';
import './panel.scss';
import './color.scss';

const ICONO_ACTIVA: Record<Activa, string> = {
  hoy: 'inicio',
  eventos: 'eventos',
  ventas: 'ordenes',
  mas: 'mas',
};

export type ContextoPanel = {
  token: string | null;
  role: string | null;
  /** Los módulos de la cuenta: de ellos salen la barra, «Más» y lo que cada pantalla ofrece. */
  modulos: ReadonlySet<Modulo>;
  nombre: string;
  persona: Persona;
  tema: 'claro' | 'oscuro';
  cambiarTema: () => void;
  salir: () => void;
  buscar: () => void;
  /** Aviso de sin conexión, para ponerlo bajo el encabezado de cada pantalla. */
  sinRed: ReactNode;
};

export function Armazon({
  activa,
  clase,
  requiere,
  children,
}: {
  activa: Activa;
  clase: string;
  /** Módulo que pide la pantalla; sin él se dice, como en el panel de siempre. */
  requiere?: Modulo;
  children: (panel: ContextoPanel) => ReactNode;
}) {
  const router = useRouter();
  const sesion = useSession();
  const { status, role } = sesion;
  const modulos = useModulos(sesion.token, role);
  const { tema, alternar } = useTemaV5();
  const [buscando, setBuscando] = useState(false);
  const conexion = useConnectionStatus();
  // En el servidor no hay red que mirar (Node trae un navigator sin onLine): el aviso solo después de montar.
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const lista = status === 'authenticated' && role !== 'PROMOTER' && canAccessBackoffice(role);

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
    else if (status === 'authenticated' && role === 'PROMOTER') router.replace('/promotor');
  }, [router, status, role]);

  useEffect(() => {
    if (!lista) return undefined;
    const tecla = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const escribiendo =
        t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable === true;
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
        (e.key === '/' && !escribiendo && !e.ctrlKey && !e.metaKey && !e.altKey)
      ) {
        e.preventDefault();
        setBuscando(true);
      } else if (e.key === 'Escape') {
        setBuscando(false);
      }
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [lista]);

  if (status === 'authenticated' && role !== 'PROMOTER' && !canAccessBackoffice(role)) {
    return (
      <NoPanelAccess
        role={role}
        onSignOut={() => void sesion.signOut().finally(() => router.replace('/login'))}
      />
    );
  }

  const nombre = sesion.user?.name || (sesion.user?.email ?? '').split('@')[0] || '';
  const persona = personaDe(sesion.user, role);
  const items = navegacionDe(modulos, activa);
  const temaSistema = tema === 'dark' ? 'oscuro' : 'claro';

  const contexto: ContextoPanel = {
    token: sesion.token,
    role,
    modulos,
    nombre,
    persona,
    tema: temaSistema,
    cambiarTema: alternar,
    salir: () => void sesion.signOut().finally(() => router.replace('/login')),
    buscar: () => setBuscando(true),
    sinRed:
      montado && conexion.tone === 'offline' ? (
        <div className="aviso" role="status">
          <Glifo nombre="wifi-slash" peso="bold" tam={20} />
          <span>
            <b>Sin conexión</b>
            <span>Lo que ves puede estar atrasado.</span>
          </span>
        </div>
      ) : null,
  };

  let cuerpo: ReactNode;
  if (status === 'loading' || !lista) {
    cuerpo = (
      <div className="esqueleto" aria-busy="true" aria-label="Cargando">
        <div className="card hueso" />
        <div className="card hueso" />
      </div>
    );
  } else if (!sesion.organizationId) {
    cuerpo = (
      <Estado glifo="lock-simple" titulo="Tu usuario no tiene organización asignada">
        Pide a un administrador que te invite a la organización correcta.
      </Estado>
    );
  } else if (requiere && !modulos.has(requiere)) {
    cuerpo = (
      <Estado glifo="lock-simple" titulo="Tu rol no incluye esta pantalla">
        Abre otra sección desde «Más».
      </Estado>
    );
  } else {
    cuerpo = children(contexto);
  }

  return (
    <Marco
      tema={temaSistema}
      items={items}
      persona={persona}
      Link={Link}
      clase={`panel ${clase} m-${ICONO_ACTIVA[activa]}`}
      pie={
        buscando ? (
          <Buscador
            token={sesion.token}
            role={role}
            modulos={modulos}
            onCerrar={() => setBuscando(false)}
          />
        ) : null
      }
    >
      {cuerpo}
    </Marco>
  );
}
