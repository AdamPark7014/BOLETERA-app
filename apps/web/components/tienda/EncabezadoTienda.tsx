'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { getStoredUser, type AuthUser } from '@/lib/auth';
import { useCabezaGrande } from './CabezaContexto';
import styles from './tienda6.module.scss';

function iniciales(u: AuthUser): string {
  const a = u.firstName?.trim()?.[0] ?? '';
  const b = u.lastName?.trim()?.[0] ?? '';
  return (a + b || u.email?.[0] || '·').toUpperCase();
}

/** Logo real de la marca: «Black» caligráfico y «★ TICKET ★» debajo. Hereda el color. */
export function LogoTienda({ className = '' }: { className?: string }) {
  return (
    <span className={`${styles.logo} ${className}`} role="img" aria-label="Black Ticket">
      <span className={styles.logoS} aria-hidden="true">
        Black
      </span>
      <span className={styles.logoP} aria-hidden="true">
        ★ TICKET ★
      </span>
    </span>
  );
}

const Lupa = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

type Props = {
  /**
   * `escenario`: transparente sobre la foto o el recinto del evento (Inicio y ficha).
   * `solido`: fijo arriba con fondo oscuro (todo lo demás). `compacto`: sin buscador (pago, fila de espera).
   */
  variante?: 'escenario' | 'solido' | 'compacto';
  /** Enlaces de categorías junto al logo (solo pantallas anchas; en el teléfono están en la portada). */
  categorias?: { href: string; etiqueta: string }[];
};

/**
 * Encabezado único de la tienda: el mismo en todas las páginas (Inicio, evento, pago, boletos, cuenta, búsqueda y páginas
 * legales). Logo, buscador al centro, «Mis boletos» y «Entrar» (o las iniciales de la cuenta).
 */
export function EncabezadoTienda(props: Props) {
  const piezas = useCabezaGrande();
  // Pagar y la fila siguen con el encabezado corto: ahí nada debe distraer.
  if (piezas && props.variante !== 'compacto') return <>{piezas.cabeza}</>;
  return <EncabezadoDeSiempre {...props} />;
}

function EncabezadoDeSiempre({ variante = 'solido', categorias }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [usuario, setUsuario] = useState<AuthUser | null>(null);
  const [listo, setListo] = useState(false);
  const [q, setQ] = useState('');
  // En el teléfono el buscador es angosto: «Buscar» en vez de la frase completa (la etiqueta sigue completa).
  const [corto, setCorto] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 760px)');
    const ver = () => setCorto(m.matches);
    ver();
    m.addEventListener('change', ver);
    return () => m.removeEventListener('change', ver);
  }, []);
  const enLogin = pathname?.startsWith('/login') ?? false;
  const conBuscador = variante !== 'compacto' && !enLogin && pathname !== '/buscar';

  useEffect(() => {
    setUsuario(getStoredUser());
    setListo(true);
  }, [pathname]);

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const texto = q.trim();
    router.push(texto ? `/buscar?q=${encodeURIComponent(texto)}` : '/buscar');
  };

  return (
    <>
      <a className={styles.saltar} href="#contenido">
        Saltar al contenido
      </a>
      <header className={styles.hdr} data-variante={variante} data-site-header="">
        <div className={`${styles.w} ${styles.hd}`}>
          <Link href="/" className={styles.hdLogo} aria-label="Black Ticket, inicio">
            <LogoTienda />
          </Link>
          {categorias?.length ? (
            <nav className={styles.hdCats} aria-label="Categorías">
              {categorias.map((c) => (
                <Link key={c.href} href={c.href}>
                  {c.etiqueta}
                </Link>
              ))}
            </nav>
          ) : null}
          {conBuscador ? (
            <form className={styles.buscar} role="search" onSubmit={buscar}>
              <Lupa />
              <label className={styles.sr} htmlFor="bt-buscar">
                Buscar artista, recinto o ciudad
              </label>
              <input
                id="bt-buscar"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={corto ? 'Buscar' : 'Buscar artista, recinto o ciudad'}
              />
            </form>
          ) : (
            <span className={styles.hdEspacio} />
          )}
          <nav className={styles.acc} aria-label="Cuenta">
            <Link href="/cuenta" className={`${styles.btn} ${styles.fant} ${styles.accBoletos}`}>
              Mis boletos
            </Link>
            {!listo ? (
              <span className={styles.accHueco} aria-hidden="true" />
            ) : usuario ? (
              <Link
                href="/cuenta"
                className={styles.avatar}
                aria-label={`Cuenta de ${usuario.firstName || usuario.email}`}
              >
                {iniciales(usuario)}
              </Link>
            ) : enLogin ? null : (
              <Link href="/login" className={`${styles.btn} ${styles.vid}`}>
                Entrar
              </Link>
            )}
          </nav>
        </div>
      </header>
    </>
  );
}

/** Pie único de la tienda. */
export function PieTienda({ oscuro = false }: { oscuro?: boolean }) {
  const anio = new Date().getFullYear();
  return (
    <footer className={styles.pie} data-oscuro={oscuro ? '' : undefined}>
      <div className={`${styles.w} ${styles.pieIn}`}>
        <span>© {anio} Black Ticket</span>
        <nav aria-label="Ayuda y avisos legales">
          <Link href="/ayuda">Ayuda</Link>
          <Link href="/terminos">Términos</Link>
          <Link href="/privacidad">Privacidad</Link>
          <Link href="/puntos-de-venta">Puntos de venta</Link>
        </nav>
      </div>
    </footer>
  );
}
