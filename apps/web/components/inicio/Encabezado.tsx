'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { getStoredUser, type AuthUser } from '@/lib/auth';
import { textos } from '@/lib/inicio/textos';
import { Icono } from './Icono';
import { Logo } from './Logo';
import { guardarTema, temaActual } from './tema';
import styles from './inicio.module.scss';

type Props = {
  ciudad: string | null;
  ciudades: { nombre: string; cuenta: number }[];
  categorias: { clave: string; etiqueta: string; href: string }[];
  hayMembresias: boolean;
  /** Sólido desde arriba (resultados de búsqueda y estados sin héroe). */
  solido?: boolean;
};

function iniciales(u: AuthUser): string {
  const a = u.firstName?.trim()?.[0] ?? '';
  const b = u.lastName?.trim()?.[0] ?? '';
  return (a + b || u.email?.[0] || '·').toUpperCase();
}

export function Encabezado({ ciudad, ciudades, categorias, hayMembresias, solido = false }: Props) {
  const t = textos();
  const [pasado, setPasado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [usuario, setUsuario] = useState<AuthUser | null>(null);
  const idLista = useId();
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setUsuario(getStoredUser());
  }, []);

  // Transparente sobre el héroe, sólido pasados 60 px.
  useEffect(() => {
    let cuadro = 0;
    const leer = () => {
      cuadro = 0;
      setPasado(window.scrollY > 60);
    };
    const alMover = () => {
      if (!cuadro) cuadro = requestAnimationFrame(leer);
    };
    leer();
    window.addEventListener('scroll', alMover, { passive: true });
    return () => {
      window.removeEventListener('scroll', alMover);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, []);

  // El selector de ciudad se cierra con Escape, con un clic fuera o al salir con Tab.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    const foco = (e: FocusEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    document.addEventListener('focusin', foco);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('focusin', foco);
    };
  }, [abierto]);

  const alCambiarTema = () => guardarTema(temaActual() === 'oscuro' ? 'claro' : 'oscuro');
  const destinoCuenta = usuario ? '/cuenta?tab=datos' : '/login';

  return (
    <header className={styles.hdr} data-solid={solido || pasado ? '' : undefined}>
      <div className={styles.hdrIn}>
        <Link href="/" className={styles.hdrLogo} aria-label={t.inicioAria}>
          <Logo />
        </Link>

        <nav className={styles.hdrNav} aria-label={t.navAria}>
          {categorias.map((c) => (
            <Link key={c.clave} href={c.href}>
              {c.etiqueta}
            </Link>
          ))}
          {hayMembresias ? <Link href="/membresias">{t.membresias}</Link> : null}
        </nav>

        <div className={styles.hdrAct}>
          {ciudades.length > 0 ? (
            <div className={`${styles.ciudadWrap} ${styles.hdrCiudad}`} ref={caja}>
              <button
                ref={boton}
                type="button"
                className={styles.ciudadBtn}
                aria-haspopup="true"
                aria-expanded={abierto}
                aria-controls={idLista}
                aria-label={t.ciudadAria(ciudad ?? t.todasLasCiudades)}
                onClick={() => setAbierto((v) => !v)}
              >
                <Icono nombre="map-pin-fill" tam={18} />
                <span>{ciudad ?? t.todasLasCiudades}</span>
                <Icono nombre="caret-down-bold" tam={12} />
              </button>
              {abierto ? (
                <ul id={idLista} className={styles.ciudadLista}>
                  <li>
                    <Link
                      href="/"
                      className={styles.ciudadOpc}
                      aria-current={ciudad ? undefined : 'true'}
                      onClick={() => setAbierto(false)}
                    >
                      {t.todasLasCiudades}
                    </Link>
                  </li>
                  {ciudades.map((c) => (
                    <li key={c.nombre}>
                      <Link
                        href={`/?city=${encodeURIComponent(c.nombre)}`}
                        className={styles.ciudadOpc}
                        aria-current={c.nombre === ciudad ? 'true' : undefined}
                        onClick={() => setAbierto(false)}
                      >
                        {c.nombre}
                        <small>{c.cuenta}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <Link href="/buscar" className={`${styles.ibtn} ${styles.soloTel}`} aria-label={t.buscar}>
            <Icono nombre="magnifying-glass" tam={22} />
          </Link>

          <button
            type="button"
            className={styles.ibtn}
            aria-label={t.temaAria}
            onClick={alCambiarTema}
          >
            <Icono nombre="moon" tam={20} className={styles.tmLuna} />
            <Icono nombre="sun" tam={20} className={styles.tmSol} />
          </button>

          <Link href="/cuenta" className={styles.hdrLink}>
            {t.misBoletos}
          </Link>

          {usuario ? (
            <Link
              href="/cuenta?tab=datos"
              className={`${styles.avatar} ${styles.hdrEntrar}`}
              aria-label={t.cuentaDe(usuario.firstName || usuario.email)}
            >
              {iniciales(usuario)}
            </Link>
          ) : (
            <Link
              href="/login"
              className={`${styles.btn} ${styles.btnChamp} ${styles.btnSm} ${styles.hdrEntrar}`}
            >
              {t.entrar}
            </Link>
          )}

          <Link
            href={destinoCuenta}
            className={`${styles.ibtn} ${styles.soloTel}`}
            aria-label={t.cuenta}
          >
            <Icono nombre="user-circle" tam={24} />
          </Link>
        </div>
      </div>
    </header>
  );
}
