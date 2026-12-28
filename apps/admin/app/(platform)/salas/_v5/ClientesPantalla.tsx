'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { V4Avatar, V4Card, V4Icon, V4State } from '@boletera/ui';
import { salas, type Client } from '@/components/salas/api';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Buscador, iniciales, panel } from '../../_listas/Panel';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import { tipoCliente } from './salas';
import s from './salas.module.scss';

export function ClientesPantalla() {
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
  const nuevo = usePanelNuevo();
  const { datos, error, cargando, reintentar } = useCarga<Client[]>(sesion, true, (token) =>
    salas.clients(token)
  );
  const [consulta, setConsulta] = useState('');
  const q = consulta.trim().toLowerCase();
  const lista = (datos ?? []).filter((c) => !q || c.name.toLowerCase().includes(q));

  return (
    <Pantalla
      etiqueta="Clientes"
      titulo={nuevo ? 'Mensajes' : 'Salas y accesos'}
      sesion={sesion}
      permiso
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <div className={panel.pila}>
          <ListaCabecera
            titulo={nuevo ? 'Mensajes' : 'Salas y accesos'}
            subtitulo="Cada cliente con sus salas y sus accesos."
          />
          <div className={s.busqueda}>
            <Buscador
              valor={consulta}
              onChange={setConsulta}
              etiqueta="Buscar cliente"
              placeholder="Buscar cliente"
            />
          </div>
          {datos.length === 0 ? (
            <V4Card>
              <V4State icon="users" title="Todavía no hay clientes">
                Aparecen cuando se da de alta una organización.
              </V4State>
            </V4Card>
          ) : lista.length === 0 ? (
            <V4Card>
              <V4State icon="magnifying-glass" title="Ningún cliente con ese nombre">
                Prueba con otra palabra.
              </V4State>
            </V4Card>
          ) : (
            <div className={s.rejilla}>
              {lista.map((c) => (
                <Link key={c.id} href={`/clientes/${c.id}`} className={s.cliente}>
                  <span className={s.clienteCabeza}>
                    <V4Avatar initials={iniciales(c.name)} size={52} />
                    <span className={s.clienteNombre}>
                      <strong>{c.name}</strong>
                      <span>{tipoCliente(c.type, c.city)}</span>
                    </span>
                    <span className={s.flecha} aria-hidden="true">
                      <V4Icon name="caret-right" size={16} />
                    </span>
                  </span>
                  <span className={s.cifrasCliente}>
                    <span>
                      <b>{c.events}</b>
                      Eventos
                    </span>
                    <span>
                      <b data-aviso={c.openThreads > 0 ? 'si' : undefined}>{c.openThreads}</b>
                      Hilos abiertos
                    </span>
                    <span>
                      <b>{c.accounts}</b>
                      Accesos
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </Pantalla>
  );
}
