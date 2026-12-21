'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { ocultoEn, rejillaSemana } from '@/lib/inicio/rejilla';
import { textos } from '@/lib/inicio/textos';
import type { InicioDatos } from '@/lib/inicio/tipos';
import { Cartel } from './Cartel';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

type Props = {
  semana: InicioDatos['semana'];
  ciudad: string | null;
};

/**
 * «Esta semana»: los carteles de los próximos siete días con filtro por día. Si esa semana no hay nada se llama
 * «Próximos eventos» y enseña lo que sigue: nunca queda vacío.
 */
export function EstaSemana({ semana, ciudad }: Props) {
  const t = textos();
  const [dia, setDia] = useState('');
  const { eventos, dias, modo, total } = semana;
  if (eventos.length === 0) return null;
  const visibles = dia ? eventos.filter((e) => e.fecha.dia === dia) : eventos;
  const resto = total - eventos.length;
  const rejilla = rejillaSemana(visibles.length);
  const recortado = [rejilla.ancha, rejilla.media, rejilla.tableta].some(
    (p) => p.visibles < visibles.length
  );
  const params = new URLSearchParams();
  if (modo === 'semana') params.set('q', 'esta semana');
  if (ciudad) params.set('city', ciudad);
  const qs = params.toString();
  const hrefTodos = qs ? `/buscar?${qs}` : '/buscar';

  return (
    <section className={`${styles.sec} ${styles.wrap}`} aria-labelledby="inicio-semana">
      <header className={`${styles.secH} ${styles.rv}`} data-rv>
        <div>
          <p className={styles.kick}>
            {modo === 'semana' ? t.proximosDias(ciudad) : t.loProximo(ciudad)}
          </p>
          <h2 id="inicio-semana" className={styles.h2}>
            {modo === 'semana' ? t.estaSemanaTitulo : t.proximosTitulo}
          </h2>
        </div>
        {dias.length > 0 ? (
          <div className={styles.days} role="group" aria-label={t.filtrarDia} data-scroll-x>
            <button
              type="button"
              className={`${styles.chip} ${dia === '' ? styles.chipOn : ''}`}
              aria-pressed={dia === ''}
              onClick={() => setDia('')}
            >
              {t.todos} <small>{eventos.length}</small>
            </button>
            {dias.map((d) => (
              <button
                key={d.clave}
                type="button"
                className={`${styles.chip} ${dia === d.clave ? styles.chipOn : ''}`}
                aria-pressed={dia === d.clave}
                onClick={() => setDia(d.clave)}
              >
                {d.etiqueta} <small>{d.cuenta}</small>
              </button>
            ))}
          </div>
        ) : null}
      </header>
      <div
        className={`${styles.prow} ${styles.rv}`}
        data-rv
        data-scroll-x
        data-ca={rejilla.ancha.columnas}
        data-cm={rejilla.media.columnas}
        data-ct={rejilla.tableta.columnas}
        style={
          {
            '--ca': rejilla.ancha.columnas,
            '--cm': rejilla.media.columnas,
            '--ct': rejilla.tableta.columnas,
          } as CSSProperties
        }
      >
        {visibles.map((c, i) => (
          <Cartel key={c.id} c={c} oculto={ocultoEn(i, rejilla)} />
        ))}
      </div>
      {resto > 0 || recortado ? (
        <p className={styles.mas}>
          <Link className={styles.lnk} href={hrefTodos}>
            {/* Con carteles escondidos en alguna pantalla el número no sería el mismo en todas: texto sin cifra. */}
            {recortado ? t.verTodos : t.verMas(resto)}
            <Icono nombre="arrow-right-bold" tam={18} />
          </Link>
        </p>
      ) : null}
    </section>
  );
}
