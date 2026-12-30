'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { V4Button, V4Icon, V4Skeleton, formatDayMonth } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { CampoSeleccion, CampoTexto } from '../_v5/campos';
import { Casilla, FilaInterruptor } from '../events/[id]/edit/componentes';
import {
  MAX_REINGRESOS,
  borradorDe,
  hayCambios,
  nombreLibre,
  paraGuardar,
  queFalta,
  type Borrador,
  type PuertaEditada,
  type PuertasGuardadas,
} from './_lib/puertas';
import s from './dia.module.scss';

type Funcion = { id: string; title: string; startsAt: string };

/** Qué puertas hay, qué zona entra por cada una y si se puede salir y volver. Lo leen el escáner del panel y las apps. */
export function PuertasDelEvento({
  funciones,
  token,
}: {
  funciones: readonly Funcion[];
  token: string;
}) {
  const [elegida, setElegida] = useState('');
  const eventId = funciones.some((f) => f.id === elegida) ? elegida : (funciones[0]?.id ?? '');
  const clave = ['puertas-evento', eventId] as const;
  const ruta = `/access/events/${encodeURIComponent(eventId)}/gates`;
  const q = useQuery({
    queryKey: clave,
    enabled: Boolean(eventId),
    queryFn: () => adminApi<PuertasGuardadas>(ruta, token),
    // Releer al volver a la ventana borraría lo que se está escribiendo.
    refetchOnWindowFocus: false,
  });
  const guardado = useMemo(() => (q.data ? borradorDe(q.data) : null), [q.data]);
  const [b, setB] = useState<Borrador | null>(null);
  useEffect(() => setB(guardado), [guardado]);

  const cliente = useQueryClient();
  const guardar = useMutation({
    mutationFn: (borrador: Borrador) =>
      adminApi<PuertasGuardadas>(ruta, token, {
        method: 'PUT',
        body: JSON.stringify(paraGuardar(borrador)),
      }),
    onSuccess: (data) => cliente.setQueryData(clave, data),
  });

  const cambiar = (parte: Partial<Borrador>) => {
    guardar.reset();
    setB((v) => (v ? { ...v, ...parte } : v));
  };
  const cambiarPuerta = (cual: string, parte: Partial<PuertaEditada>) =>
    b && cambiar({ puertas: b.puertas.map((p) => (p.clave === cual ? { ...p, ...parte } : p)) });

  const zonas = q.data?.zones ?? [];
  const cambios = Boolean(b && guardado && hayCambios(b, guardado));
  const falta = b ? queFalta(b, zonas) : null;

  return (
    <section className={s.tarjeta} aria-labelledby="dia-puertas">
      <div className={s.tarjetaCabeza}>
        <h2 className={s.tarjetaTitulo} id="dia-puertas">
          Puertas
        </h2>
        <span className={s.etiquetaPeriodo}>Quién entra por dónde</span>
      </div>

      <CampoSeleccion
        etiqueta="Evento"
        className={s.puertasEvento}
        value={eventId}
        disabled={guardar.isPending}
        onChange={(e) => {
          guardar.reset();
          setB(null);
          setElegida(e.target.value);
        }}
      >
        {funciones.map((f) => (
          <option key={f.id} value={f.id}>
            {`${f.title} · ${formatDayMonth(f.startsAt)}`}
          </option>
        ))}
      </CampoSeleccion>

      {q.isError ? (
        <div className={s.puertasAviso} role="alert">
          <p>No se pudieron leer las puertas de este evento.</p>
          <V4Button variant="secondary" onClick={() => void q.refetch()}>
            <V4Icon name="arrows-clockwise" size={16} />
            Reintentar
          </V4Button>
        </div>
      ) : !b ? (
        <div className={s.cargando} aria-busy="true" aria-label="Cargando puertas">
          <V4Skeleton height={96} radius={16} />
          <V4Skeleton height={96} radius={16} />
        </div>
      ) : (
        <form
          className={s.puertasForma}
          onSubmit={(e) => {
            e.preventDefault();
            if (!falta) guardar.mutate(b);
          }}
        >
          {b.puertas.length === 0 ? (
            <p className={s.nota}>
              Sin puertas, cualquier boleto entra por cualquier lado. Agrega una para repartir a la
              gente por zona.
            </p>
          ) : (
            <ul className={s.puertas}>
              {b.puertas.map((p) => (
                <li key={p.clave} className={s.puerta}>
                  <div className={s.puertaNombre}>
                    <CampoTexto
                      etiqueta="Nombre de la puerta"
                      value={p.nombre}
                      maxLength={40}
                      autoComplete="off"
                      onChange={(e) => cambiarPuerta(p.clave, { nombre: e.target.value })}
                    />
                    <V4Button
                      type="button"
                      variant="secondary"
                      aria-label={`Quitar ${p.nombre || 'puerta'}`}
                      onClick={() =>
                        cambiar({ puertas: b.puertas.filter((o) => o.clave !== p.clave) })
                      }
                    >
                      <V4Icon name="x" size={16} />
                      Quitar
                    </V4Button>
                  </div>
                  {zonas.length > 1 ? (
                    <fieldset className={s.puertaZonas}>
                      <legend>{p.zonas.length ? 'Solo entran' : 'Entran todas las zonas'}</legend>
                      <div>
                        {zonas.map((z) => (
                          <Casilla
                            key={z.zone}
                            etiqueta={z.name}
                            marcada={p.zonas.includes(z.zone)}
                            onChange={(si) =>
                              cambiarPuerta(p.clave, {
                                zonas: zonas
                                  .map((x) => x.zone)
                                  .filter((x) => (x === z.zone ? si : p.zonas.includes(x))),
                              })
                            }
                          />
                        ))}
                      </div>
                    </fieldset>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <V4Button
            type="button"
            variant="secondary"
            className={s.puertasAgregar}
            onClick={() =>
              cambiar({
                puertas: [
                  ...b.puertas,
                  {
                    clave: crypto.randomUUID(),
                    id: null,
                    nombre: nombreLibre(b.puertas),
                    zonas: [],
                  },
                ],
              })
            }
          >
            <V4Icon name="plus" size={16} />
            Agregar puerta
          </V4Button>

          <div className={s.puertasReingreso}>
            <FilaInterruptor
              etiqueta="Permitir salir y volver a entrar"
              pista="La puerta marca la salida; al volver, el mismo boleto abre otra vez."
              encendido={b.reingreso}
              onChange={(reingreso) => cambiar({ reingreso })}
            />
            {b.reingreso ? (
              <CampoTexto
                etiqueta="Veces que puede volver"
                className={s.puertasVeces}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_REINGRESOS}
                value={b.veces || ''}
                onChange={(e) => cambiar({ veces: Math.floor(Number(e.target.value)) })}
              />
            ) : null}
          </div>

          <div className={s.puertasPie}>
            <p
              role={guardar.isError ? 'alert' : 'status'}
              data-tono={guardar.isError || (cambios && falta) ? 'mal' : undefined}
            >
              {guardar.isError
                ? guardar.error instanceof Error
                  ? guardar.error.message
                  : 'No se guardó. Inténtalo de nuevo.'
                : cambios
                  ? (falta ?? 'Hay cambios sin guardar.')
                  : guardar.isSuccess
                    ? 'Guardado. Ya lo usan los escáneres.'
                    : ''}
            </p>
            <V4Button
              type="submit"
              variant="primary"
              disabled={!cambios || Boolean(falta) || guardar.isPending}
            >
              {guardar.isPending ? 'Guardando…' : 'Guardar puertas'}
            </V4Button>
          </div>
        </form>
      )}
    </section>
  );
}
