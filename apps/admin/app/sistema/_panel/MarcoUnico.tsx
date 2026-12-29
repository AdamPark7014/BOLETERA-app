'use client';

/**
 * El marco del sistema único para las pantallas del panel que ya existían: la misma barra que Hoy, Eventos y Ventas,
 * y arriba solo «Atrás», el título (cuando el grande ya salió de la vista) y Buscar. Lo monta `AdminFrame` con el
 * interruptor encendido; el contenido de cada pantalla no cambia.
 */
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BlackTicketRoot, V4Root } from '@boletera/ui';
import { Glifo, Marco } from '@boletera/ui/src/sistema';
import '@boletera/ui/src/styles/v4.scss';
import { atrasDe, pestanaDe, pestanasDeReportes, pestanasPropias } from '@/lib/sistema-atras';
import { useSession } from '@/lib/use-session';
import { TemaContext, useTituloVisible } from '../../(platform)/_v5/MarcoV5';
import v5 from '../../(platform)/_v5/MarcoV5.module.scss';
import { useBordesDeTira } from '../../(platform)/events/[id]/edit/componentes';
import { useTemaV5 } from '../../(platform)/_v5/useTemaV5';
import frame from '../../(platform)/events/_ticket/frame.module.scss';
import { Buscador } from './Buscador';
import s from './MarcoUnico.module.scss';
import { seccionesDe, useModulos } from './modulos';
import { EnPanelNuevo } from './contexto';
import { iconoDeRuta } from './color';
import { navegacionDe, personaDe } from './navegacion';
import './color.scss';
import './panel.scss';

export type Hermana = { id: string; label: string; href: string };

/** En la tira de pestañas, la palabra corta: con la larga, Dinero ocupaba dos renglones en la tableta. */
const CORTAS: Record<string, string> = { '/dinero/cargos': 'Cargos' };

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
  const router = useRouter();
  const icono = iconoDeRuta(ruta);
  const seccion = useSearchParams().get('seccion');
  const sesion = useSession();
  const modulos = useModulos(sesion.token, sesion.role);
  const { tema } = useTemaV5();
  const [buscando, setBuscando] = useState(false);
  const tira = useRef<HTMLElement | null>(null);
  const base = navegacionDe(modulos, pestanaDe(ruta), ruta);
  const suyas = new Set(
    seccionesDe(sesion.role, modulos).flatMap((g) => g.items.map((i) => i.href))
  );
  const pestanas =
    pestanasDeReportes(ruta, {
      reportes: suyas.has('/reports'),
      analitica: suyas.has('/analytics'),
    }) ??
    pestanasPropias(
      hermanas,
      base.filter((b) => !b.soloLateral).map((b) => b.href),
      ruta
    );
  // La pestaña en la que se está siempre a la vista, no cortada al borde de la tira.
  useEffect(() => {
    const el = tira.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const caja = tira.current;
    if (!el || !caja) return;
    // Al centro si cabe con aire a los lados; si no, desde su primera letra, pasando el velo del borde.
    const aire = Math.max(18, (caja.clientWidth - el.offsetWidth) / 2);
    caja.scrollLeft = el.offsetLeft - caja.offsetLeft - aire;
  }, [ruta, pestanas.length]);
  const bordes = useBordesDeTira(tira, `${ruta}-${pestanas.length}`);
  // Dentro de un evento u otra ficha ya hay pestañas propias: las del módulo solo salen en sus listas.
  const conPestanas = pestanas.length > 1 && pestanas.some((h) => h.href.split('?')[0] === ruta);
  // El módulo de la barra al que pertenece esta pantalla: queda encendido también en sus otras pestañas, y sin flecha
  // de regreso, porque ya se está en él. Calendario no: comparte pestañas con Analítica, pero no es su módulo.
  const modulo =
    base.find((b) => b.href === ruta) ??
    // Analítica es la lectura a fondo de Reportes: en la barra se enciende ese, no «Módulos».
    (ruta === '/analytics' ? base.find((b) => b.href === '/reports') : undefined) ??
    (conPestanas
      ? base.find(
          (b) =>
            b.soloLateral &&
            b.href !== '/calendar' &&
            pestanas.some((h) => h.href.split('?')[0] === b.href)
        )
      : undefined);
  // Sin pestañas ni flecha, Buscar comparte renglón con el título: la barra solo se pinta cuando el título ya subió.
  const sola = !!modulo && !conPestanas;
  const tituloVisible = useTituloVisible(sola ? 24 : 64);
  // En el teléfono esos módulos viven en «Más»: ahí se enciende «Más» (con barra lateral, <Marco> deja solo el módulo).
  const barra = modulo
    ? base.map((b) => ({
        ...b,
        activo: b === modulo || (!!modulo.soloLateral && b.glifo === 'squares-four'),
      }))
    : base;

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
        items={barra}
        persona={personaDe(sesion.user, sesion.role)}
        Link={Link}
        clase={`panel ${s.soloNav} m-${icono}`}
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
          className={`${v5.marco} ${s.cuerpo} m-${icono}`}
          data-marco-v5=""
          data-marco-unico=""
        >
          <header
            className={s.barra}
            data-raiz={modulo ? '' : undefined}
            data-en-barra={modulo?.href === ruta && !modulo.soloLateral ? '' : undefined}
            data-pestanas={conPestanas ? '' : undefined}
            data-sola={sola ? '' : undefined}
          >
            <Link href={atrasDe(ruta, seccion)} className={s.circulo} aria-label="Atrás">
              <Glifo nombre="caret-left" peso="bold" tam={20} />
            </Link>
            <p
              className={tituloVisible ? `${s.titulo} ${s.tituloOn}` : s.titulo}
              aria-hidden={tituloVisible ? undefined : true}
            >
              {titulo}
            </p>
            {conPestanas ? (
              // Teléfono: la tira salía con palabras cortadas en las dos orillas.
              <label className={s.selector}>
                <span aria-hidden="true">
                  {pestanas.find((h) => h.id === actual || h.href === ruta)?.label ?? titulo}
                  <Glifo nombre="caret-down" peso="bold" tam={16} />
                </span>
                <select
                  aria-label="Ir a otra pantalla de este módulo"
                  value={pestanas.find((h) => h.id === actual || h.href === ruta)?.href ?? ''}
                  onChange={(e) => router.push(e.target.value)}
                >
                  {pestanas.map((h) => (
                    <option key={h.id} value={h.href}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {conPestanas ? (
              <nav
                ref={tira}
                className={s.hermanas}
                aria-label="Pantallas de este módulo"
                data-scroll-x
                data-izq={bordes.izq ? '' : undefined}
                data-der={bordes.der ? '' : undefined}
              >
                {pestanas.map((h) => (
                  <Link
                    key={h.id}
                    href={h.href}
                    aria-current={h.id === actual || h.href === ruta ? 'page' : undefined}
                  >
                    {CORTAS[h.href] ?? h.label}
                  </Link>
                ))}
              </nav>
            ) : null}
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
