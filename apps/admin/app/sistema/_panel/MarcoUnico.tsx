'use client';

/**
 * El marco del sistema único para las pantallas del panel que ya existían: la misma barra que Hoy, Eventos y Ventas,
 * y arriba solo «Atrás», el título (cuando el grande ya salió de la vista) y Buscar. Lo monta `AdminFrame` con el
 * interruptor encendido; el contenido de cada pantalla no cambia.
 */
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BlackTicketRoot, V4Root } from '@boletera/ui';
import { Glifo, Marco } from '@boletera/ui/src/sistema';
import '@boletera/ui/src/styles/v4.scss';
import { atrasDe, pestanaDe } from '@/lib/sistema-atras';
import { useSession } from '@/lib/use-session';
import { TemaContext, useTituloVisible } from '../../(platform)/_v5/MarcoV5';
import v5 from '../../(platform)/_v5/MarcoV5.module.scss';
import { useBordesDeTira } from '../../(platform)/events/[id]/edit/componentes';
import { useTemaV5 } from '../../(platform)/_v5/useTemaV5';
import frame from '../../(platform)/events/_ticket/frame.module.scss';
import { Buscador } from './Buscador';
import s from './MarcoUnico.module.scss';
import { useModulos } from './modulos';
import { EnPanelNuevo } from './contexto';
import { navegacionDe, personaDe } from './navegacion';
import './panel.scss';

export type Hermana = { id: string; label: string; href: string };

export default function MarcoUnico({
  titulo,
  hermanas,
  actual,
  nueva,
  children,
}: {
  titulo: string;
  /** Las otras pantallas del mismo módulo: a un toque donde hay ancho. */
  hermanas: readonly Hermana[];
  actual: string | null;
  /** La pantalla ya está en v5; las demás usan los colores del marco de siempre, en claro. */
  nueva: boolean;
  children: ReactNode;
}) {
  const ruta = usePathname();
  const seccion = useSearchParams().get('seccion');
  const sesion = useSession();
  const modulos = useModulos(sesion.token, sesion.role);
  const { tema } = useTemaV5();
  const [buscando, setBuscando] = useState(false);
  const tituloVisible = useTituloVisible();
  const tira = useRef<HTMLElement | null>(null);
  const bordes = useBordesDeTira(tira, `${ruta}-${hermanas.length}`);
  // Dentro de un evento u otra ficha ya hay pestañas propias: las del módulo solo salen en sus listas.
  const enLista = hermanas.some((h) => h.href.split('?')[0] === ruta);

  useEffect(() => {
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
  }, []);

  return (
    <TemaContext.Provider value={tema}>
      <Marco
        tema={tema === 'dark' ? 'oscuro' : 'claro'}
        items={navegacionDe(modulos, pestanaDe(ruta), ruta)}
        persona={personaDe(sesion.user, sesion.role)}
        Link={Link}
        clase={`panel ${s.soloNav}`}
        pie={
          buscando ? (
            <Buscador
              token={sesion.token}
              role={sesion.role}
              modulos={modulos}
              onCerrar={() => setBuscando(false)}
            />
          ) : null
        }
      >
        {null}
      </Marco>
      <EnPanelNuevo.Provider value>
        <V4Root
          theme={tema}
          className={`${v5.marco} ${s.cuerpo}`}
          data-marco-v5=""
          data-marco-unico=""
        >
          <header className={s.barra}>
            <Link href={atrasDe(ruta, seccion)} className={s.circulo} aria-label="Atrás">
              <Glifo nombre="caret-left" peso="bold" tam={20} />
            </Link>
            <p
              className={tituloVisible ? `${s.titulo} ${s.tituloOn}` : s.titulo}
              aria-hidden={tituloVisible ? undefined : true}
            >
              {titulo}
            </p>
            <button
              type="button"
              className={s.circulo}
              aria-label="Buscar"
              aria-haspopup="dialog"
              onClick={() => setBuscando(true)}
            >
              <Glifo nombre="magnifying-glass" tam={20} />
            </button>
          </header>
          {hermanas.length > 1 && enLista ? (
            <nav
              ref={tira}
              className={s.hermanas}
              aria-label="Pantallas de este módulo"
              data-scroll-x
              data-izq={bordes.izq ? '' : undefined}
              data-der={bordes.der ? '' : undefined}
            >
              {hermanas.map((h) => (
                <Link key={h.id} href={h.href} aria-current={h.id === actual ? 'page' : undefined}>
                  {h.label}
                </Link>
              ))}
            </nav>
          ) : null}
          <div id="contenido-frame" className={s.pagina}>
            {nueva ? (
              children
            ) : (
              <BlackTicketRoot
                density="admin"
                className={tema === 'dark' ? frame.root : `${frame.root} ${frame.claro}`}
              >
                <div className={`${frame.canvas} ${s.lienzo}`}>{children}</div>
              </BlackTicketRoot>
            )}
          </div>
        </V4Root>
      </EnPanelNuevo.Provider>
    </TemaContext.Provider>
  );
}
