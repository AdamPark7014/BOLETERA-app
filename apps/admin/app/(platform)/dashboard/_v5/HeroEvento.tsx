'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { V4Icon, V4Tag } from '@boletera/ui';
import { WEB_URL } from '@/lib/web-url';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { PanelOcupacion } from '../../_v5/PanelOcupacion';
import { cuandoEs, diasHasta, entero, faltan, fechaHora } from '../../_v5/numeros';
import { useEventoVivo } from '../../_v5/useEventoVivo';
import type { EventoProximo } from './eventos';
import s from './tablero.module.scss';

function useAhora(): number | null {
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => {
    setAhora(Date.now());
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return ahora;
}

const dos = (n: number) => String(n).padStart(2, '0');

function Cuenta({ inicio }: { inicio: string }) {
  const ahora = useAhora();
  const t = ahora == null ? null : faltan(inicio, ahora);
  const cajas: [string, string][] = [
    [t ? dos(t.d) : '––', 'días'],
    [t ? dos(t.h) : '––', 'horas'],
    [t ? dos(t.m) : '––', 'min'],
    [t ? dos(t.s) : '––', 'seg'],
  ];
  return (
    <div className={s.cuenta} aria-label="Falta para el evento" role="timer">
      {cajas.map(([n, u]) => (
        <div key={u}>
          <b>{n}</b>
          <span>{u}</span>
        </div>
      ))}
    </div>
  );
}

export function HeroEvento({
  evento,
  token,
  puedeAbrir,
}: {
  evento: EventoProximo;
  token: string | null;
  puedeAbrir: boolean;
}) {
  const vivo = useEventoVivo(token, evento.id);
  const matiz = matizDeEvento(evento.artwork);
  const cuando = cuandoEs(Math.max(0, diasHasta(evento.startsAt, Date.now())));
  const tienda = evento.publicado && evento.slug ? `${WEB_URL}/events/${evento.slug}` : null;

  return (
    <section
      className={s.hero}
      aria-label="Siguiente evento"
      data-evento=""
      style={{ ['--v4-ev-h' as string]: matiz }}
    >
      <div className={s.heroFondo} aria-hidden="true">
        <EventoArte
          artwork={evento.artwork}
          imagen={evento.imagen}
          variante="icon"
          sizes="400px"
          ancho={256}
        />
      </div>
      <div className={s.heroVelo} aria-hidden="true" />
      <div className={s.heroIzq}>
        <div className={s.heroChips}>
          <V4Tag tone="gold">Siguiente evento</V4Tag>
          <span className={s.chipCristal}>
            <V4Icon name="clock" size={14} />
            {cuando}
          </span>
        </div>
        <h2
          className={
            evento.title.length > 36 ? `${s.heroTitulo} ${s.heroTituloLargo}` : s.heroTitulo
          }
        >
          {evento.title}
        </h2>
        <ul className={s.heroMeta}>
          <li>
            <V4Icon name="calendar-blank" size={18} />
            <span>{fechaHora(evento.startsAt)}</span>
          </li>
          {evento.recinto ? (
            <li>
              <V4Icon name="map-pin" size={18} />
              <span>{evento.recinto}</span>
            </li>
          ) : null}
        </ul>
        <Cuenta inicio={evento.startsAt} />
        <div className={s.heroAcciones}>
          {puedeAbrir ? (
            <Link href={`/events/${evento.id}`} className={s.botonOro}>
              Abrir evento
              <V4Icon name="arrow-right" size={18} />
            </Link>
          ) : null}
          {tienda ? (
            <a href={tienda} target="_blank" rel="noreferrer" className={s.botonCristal}>
              <V4Icon name="arrow-up-right" size={18} />
              Ver en la tienda
            </a>
          ) : null}
        </div>
      </div>
      <div className={s.heroFoto} aria-hidden="true">
        <EventoArte
          artwork={evento.artwork}
          imagen={evento.imagen}
          variante="poster"
          sizes="(max-width: 720px) 92vw, (max-width: 1280px) 38vw, 340px"
          ancho={340}
        />
      </div>
      <div
        className={
          vivo.mapaListo && !vivo.mapa && vivo.zonas.length <= 1
            ? `${s.heroDer} ${s.heroDerCompacto}`
            : s.heroDer
        }
      >
        {vivo.estado === 'error' ? (
          <div className={s.heroError} role="alert">
            <b>No se pudo leer la ocupación</b>
            <span>
              {entero(evento.vendidos)} de {entero(evento.capacidad)} boletos vendidos.
            </span>
          </div>
        ) : (
          <PanelOcupacion vivo={vivo} matiz={matiz} />
        )}
      </div>
    </section>
  );
}
