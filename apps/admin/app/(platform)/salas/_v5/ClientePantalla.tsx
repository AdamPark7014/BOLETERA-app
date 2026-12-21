'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { V4Button, V4Card, V4Icon, V4Segmented, V4State } from '@boletera/ui';
import { ago, salas, type ClientDetail } from '@/components/salas/api';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { EventoArte } from '../../_listas/EventoArte';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { panel } from '../../_listas/Panel';
import { useArteEventos } from '../../_listas/useArteEventos';
import { AccesosVista } from './AccesosVista';
import { ordenarSalas, tipoCliente } from './salas';
import s from './salas.module.scss';

const FECHA = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Mexico_City',
});

export function ClientePantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { orgId } = useParams<{ orgId: string }>();
  const pestana = params.get('t') === 'accesos' ? 'accesos' : 'salas';
  const { datos, error, cargando, reintentar } = useCarga<ClientDetail>(
    sesion,
    true,
    (token) => salas.client(token, orgId),
    [orgId]
  );
  const arte = useArteEventos(sesion.token, true);
  const [verTodas, setVerTodas] = useState(false);

  return (
    <Pantalla
      etiqueta="Cliente"
      titulo="Cliente"
      sesion={sesion}
      permiso
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos && sesion.token ? (
        <div className={panel.pila}>
          <header className={s.encabezado}>
            <Link href="/clientes" className={s.volver}>
              <V4Icon name="caret-left" size={16} />
              Salas y accesos
            </Link>
            <h1>{datos.name}</h1>
            <p>{tipoCliente(datos.type, datos.city)}</p>
          </header>

          <div className={s.pestanas}>
            <V4Segmented
              label="Secciones del cliente"
              value={pestana}
              options={[
                { value: 'salas', label: 'Salas' },
                { value: 'accesos', label: 'Accesos' },
              ]}
              onChange={(t) => router.replace(`/clientes/${orgId}?t=${t}`)}
            />
          </div>

          {pestana === 'salas' ? (
            datos.events.length === 0 ? (
              <V4Card>
                <V4State icon="calendar-dots" title="Este cliente aún no tiene eventos">
                  Su sala aparece cuando se crea su primer evento.
                </V4State>
              </V4Card>
            ) : (
              <SalasDelCliente
                eventos={datos.events}
                arte={arte}
                verTodas={verTodas}
                onVerTodas={() => setVerTodas(true)}
              />
            )
          ) : (
            <AccesosVista token={sesion.token} cliente={datos} />
          )}
        </div>
      ) : null}
    </Pantalla>
  );
}

function SalasDelCliente({
  eventos,
  arte,
  verTodas,
  onVerTodas,
}: {
  eventos: ClientDetail['events'];
  arte: ReturnType<typeof useArteEventos>;
  verTodas: boolean;
  onVerTodas: () => void;
}) {
  const { salas: lista, ocultas } = ordenarSalas(eventos, verTodas);
  return (
    <div className={s.rejillaSalas}>
      {lista.map((e) => {
        const a = arte.get(e.id);
        return (
          <Link key={e.id} href={`/salas/${e.id}`} className={s.sala}>
            <span className={s.salaArte}>
              <EventoArte
                artwork={a?.artwork}
                imagen={a?.imagen}
                variante="card"
                sizes="(max-width: 720px) 96px, 120px"
                ancho={120}
              />
            </span>
            <span className={s.salaTextos}>
              <strong>{e.title}</strong>
              <span>
                {e.startsAt ? FECHA.format(new Date(e.startsAt)).replace(/\./g, '') : 'Sin fecha'}
                {e.venue ? ` · ${e.venue}` : ''}
              </span>
              <span className={s.salaCifras}>
                <span>
                  <b data-aviso={e.openThreads > 0 ? 'si' : undefined}>{e.openThreads}</b>
                  Hilos abiertos
                </span>
                <span>
                  <em>Último movimiento</em>
                  <b className={s.fuerte}>{e.lastActivityAt ? ago(e.lastActivityAt) : '—'}</b>
                </span>
              </span>
            </span>
            <span className={s.flecha} aria-hidden="true">
              <V4Icon name="caret-right" size={16} />
            </span>
          </Link>
        );
      })}
      {ocultas > 0 ? (
        <div className={s.verMas}>
          <V4Button variant="ghost" onClick={onVerTodas}>
            Ver los {ocultas} eventos sin movimiento
          </V4Button>
        </div>
      ) : null}
    </div>
  );
}
