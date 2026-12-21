'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getStoredUser } from '@/lib/auth';
import { textos } from '@/lib/inicio/textos';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

export type PestanaBarra = 'inicio' | 'buscar' | 'boletos' | 'perfil' | 'ninguna';

/** Barra de las apps en el teléfono: blanca, con la pestaña activa en negro y dorado. Solo se ve en pantallas angostas. */
export function BarraInferior({ activa = 'inicio' }: { activa?: PestanaBarra }) {
  const t = textos();
  const [sesion, setSesion] = useState(false);
  useEffect(() => setSesion(Boolean(getStoredUser())), []);
  return (
    <nav className={styles.tabbar} aria-label={t.barraAria}>
      <Link href="/" aria-current={activa === 'inicio' ? 'page' : undefined}>
        <Icono nombre="house-fill" tam={25} />
        <span>{t.barraInicio}</span>
      </Link>
      <Link href="/buscar" aria-current={activa === 'buscar' ? 'page' : undefined}>
        <Icono nombre="magnifying-glass" tam={25} />
        <span>{t.barraBuscar}</span>
      </Link>
      <Link href="/cuenta" aria-current={activa === 'boletos' ? 'page' : undefined}>
        <Icono nombre="ticket" tam={25} />
        <span>{t.barraBoletos}</span>
      </Link>
      <Link
        href={sesion ? '/cuenta?tab=datos' : '/login'}
        aria-current={activa === 'perfil' ? 'page' : undefined}
      >
        <Icono nombre="user-circle" tam={25} />
        <span>{t.barraPerfil}</span>
      </Link>
    </nav>
  );
}
