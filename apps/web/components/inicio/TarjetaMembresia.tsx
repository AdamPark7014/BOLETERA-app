'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getStoredUser } from '@/lib/auth';
import { textos } from '@/lib/inicio/textos';
import { Logo } from './Logo';
import styles from './inicio.module.scss';

/**
 * Tarjeta de membresía que se inclina con el cursor. Lleva el nombre de quien tiene sesión; sin sesión, el nombre del
 * plan. Nunca un nombre inventado.
 */
export function TarjetaMembresia({ nombrePlan }: { nombrePlan: string }) {
  const t = textos();
  const escenario = useRef<HTMLDivElement>(null);
  const tarjeta = useRef<HTMLDivElement>(null);
  const [nombre, setNombre] = useState<string | null>(null);

  useEffect(() => {
    const u = getStoredUser();
    const completo = [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim();
    setNombre(completo || null);
  }, []);

  useEffect(() => {
    const st = escenario.current;
    const card = tarjeta.current;
    if (!st || !card) return;
    const fino = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fino || reducido) return;
    const mover = (e: PointerEvent) => {
      const r = st.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--ry', `${(x * 22).toFixed(1)}deg`);
      card.style.setProperty('--rx', `${(-y * 16).toFixed(1)}deg`);
      card.style.setProperty('--sx', `${(x * 120).toFixed(0)}%`);
    };
    const salir = () => {
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--sx', '-30%');
    };
    st.addEventListener('pointermove', mover);
    st.addEventListener('pointerleave', salir);
    return () => {
      st.removeEventListener('pointermove', mover);
      st.removeEventListener('pointerleave', salir);
    };
  }, []);

  return (
    <div className={styles.mStage} ref={escenario} aria-hidden="true">
      <div className={styles.mCard} ref={tarjeta} style={{ '--sx': '-30%' } as CSSProperties}>
        <i className={styles.mSheen} />
        <Logo variante="tinta" tam={40} />
        <div className={styles.mRow}>
          <div>
            <span>{nombre ? t.miembro : t.membresiaKick}</span>
            <b>{(nombre ?? nombrePlan).toLocaleUpperCase('es-MX')}</b>
          </div>
        </div>
      </div>
    </div>
  );
}
