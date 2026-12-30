'use client';

import { useQuery } from '@tanstack/react-query';
import { V4Live, V4Skeleton } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { formatCount } from './_lib/format';
import s from './dia.module.scss';

type EnVivo = {
  admitted: number;
  expected: number;
  remaining: number;
  insideNow: number;
  exited: number;
  lastTenMinutes: number;
  /** Diez minutos, del más viejo al de ahora. */
  perMinute: number[];
  byGate: {
    zoneId: string | null;
    name: string;
    admitted: number;
    inside: number;
    wrongGate: number;
  }[];
};

/** Cómo va la entrada de una función de hoy: cuántos entraron, a qué ritmo y por qué puerta. */
export function EntradasEnVivo({
  funcion,
  token,
}: {
  funcion: { id: string; title: string };
  token: string;
}) {
  const q = useQuery({
    queryKey: ['puerta-en-vivo', funcion.id],
    refetchInterval: 15_000,
    queryFn: () => adminApi<EnVivo>(`/access/events/${encodeURIComponent(funcion.id)}/live`, token),
  });
  const v = q.data;
  const titulo = `vivo-${funcion.id}`;
  const avance = v?.expected ? Math.min(100, (v.admitted / v.expected) * 100) : 0;
  const pico = v ? Math.max(1, ...v.perMinute) : 1;

  return (
    <section className={s.tarjeta} aria-labelledby={titulo}>
      <div className={s.tarjetaCabeza}>
        <h2 className={s.tarjetaTitulo} id={titulo}>
          {funcion.title}
        </h2>
        <V4Live on={!q.isError} label={q.isError ? 'Sin conexión' : 'En vivo'} />
      </div>
      {!v ? (
        q.isError ? (
          <p className={s.nota}>
            No se pudo leer la entrada de esta función. Se vuelve a intentar solo.
          </p>
        ) : (
          <div className={s.cargando} aria-busy="true" aria-label="Cargando entradas">
            <V4Skeleton height={88} radius={16} />
            <V4Skeleton height={8} radius={8} />
          </div>
        )
      ) : (
        <>
          <div className={s.vivoCima}>
            <p className={s.vivoEntraron}>
              <span className={s.vivoNumero}>{formatCount(v.admitted)}</span>
              <span>de {formatCount(v.expected)} ya entraron</span>
            </p>
            <dl className={s.vivoCifras}>
              <div>
                <dt>Faltan</dt>
                <dd>{formatCount(v.remaining)}</dd>
              </div>
              {v.exited > 0 ? (
                <div>
                  <dt>Dentro ahora</dt>
                  <dd>{formatCount(v.insideNow)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Últimos 10 min</dt>
                <dd>{formatCount(v.lastTenMinutes)}</dd>
              </div>
            </dl>
          </div>
          <div className={s.vivoPista} aria-hidden="true">
            <div style={{ width: `${avance}%` }} />
          </div>
          {v.lastTenMinutes > 0 ? (
            <div
              className={s.vivoMinutos}
              role="img"
              aria-label={`Entradas por minuto en los últimos diez: ${v.perMinute.join(', ')}`}
            >
              {v.perMinute.map((n, i) => (
                <span key={i}>
                  <b>{n || ''}</b>
                  <i style={{ height: `${Math.max(4, (n / pico) * 56)}px` }} />
                  <small>{i === 9 ? 'ahora' : `−${9 - i}`}</small>
                </span>
              ))}
            </div>
          ) : null}
          {v.byGate.length > 1 || v.byGate.some((g) => g.zoneId) ? (
            <ul
              className={`${s.zonas} ${s.vivoPuertas}`}
              aria-label={`Entradas por puerta de ${funcion.title}`}
            >
              {v.byGate.map((g) => (
                <li key={g.zoneId ?? 'sin'} className={s.zona}>
                  <p className={s.zonaNombre}>
                    <b>{g.name}</b>
                    {g.wrongGate > 0 ? (
                      <small className={s.vivoOtra}>
                        {g.wrongGate === 1
                          ? '1 persona era de otra puerta'
                          : `${formatCount(g.wrongGate)} personas eran de otra puerta`}
                      </small>
                    ) : null}
                  </p>
                  <span className={s.zonaCifra}>{formatCount(g.admitted)}</span>
                  <span className={s.zonaPista} aria-hidden="true">
                    <span
                      className={s.vivoRelleno}
                      style={{
                        width: `${v.admitted ? Math.min(100, (g.admitted / v.admitted) * 100) : 0}%`,
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}
