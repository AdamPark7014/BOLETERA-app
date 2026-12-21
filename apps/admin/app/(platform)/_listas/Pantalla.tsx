'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSession } from '../events/_shared/api-state';
import { ListaCabecera } from './ListaCabecera';
import { ListaError, ListaSinAcceso, ListaSinOrganizacion, ListaSinSesion } from './ListaEstados';
import { ListaRoot } from './ListaRoot';
import { Esqueleto, panel } from './Panel';

export type Sesion = ReturnType<typeof useSession>;

/**
 * Carga una pantalla: espera la sesión, pide los datos con el token cuando el rol tiene permiso, y expone
 * `reintentar` (el botón del error). Si `dependencias` cambian (periodo, filtros) vuelve a pedir sin parpadear la
 * pantalla entera (`datos` conserva lo anterior mientras llega lo nuevo).
 */
export function useCarga<T>(
  sesion: Sesion,
  permiso: boolean,
  cargar: (token: string, orgId: string | null) => Promise<T>,
  dependencias: readonly unknown[] = []
) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [cargando, setCargando] = useState(true);
  const [intento, setIntento] = useState(0);
  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  const token = sesion.token;
  const orgId = sesion.status === 'ready' ? sesion.orgId : null;

  useEffect(() => {
    if (!token || !permiso) {
      if (sesion.status !== 'loading') setCargando(false);
      return;
    }
    let vivo = true;
    setError(null);
    setCargando((previo) => previo || datos === null);
    cargarRef
      .current(token, orgId)
      .then((resultado) => {
        if (vivo) setDatos(resultado);
      })
      .catch((causa: unknown) => {
        if (vivo) setError(causa);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
    // `datos` no es dependencia: solo decide si se muestra el esqueleto la primera vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, orgId, permiso, sesion.status, intento, ...dependencias]);

  const reintentar = useCallback(() => setIntento((n) => n + 1), []);
  return { datos, setDatos, error, cargando, reintentar };
}

/**
 * Marco de estados de una pantalla del panel: sin sesión, sin organización, sin permiso, error con «Reintentar» y
 * esqueleto. Cuando todo está bien pinta `children` dentro del mismo alcance v4 que las demás listas.
 */
export function Pantalla({
  etiqueta,
  titulo,
  sesion,
  permiso,
  error,
  cargando,
  onReintentar,
  esqueleto,
  children,
}: {
  etiqueta: string;
  /** Título que se muestra si no hay acceso (con acceso lo pinta la pantalla misma). */
  titulo: string;
  sesion: Sesion;
  permiso: boolean;
  error: unknown;
  cargando: boolean;
  onReintentar: () => void;
  esqueleto?: ReactNode;
  children: ReactNode;
}) {
  let contenido: ReactNode;
  // Todo estado lleva el título de la pantalla como h1: quien llega sin sesión, sin organización o con un error sabe dónde está.
  if (sesion.status === 'anonymous') {
    contenido = (
      <div className={panel.pila}>
        <ListaCabecera titulo={titulo} />
        <ListaSinSesion />
      </div>
    );
  } else if (sesion.status === 'no-org') {
    contenido = (
      <div className={panel.pila}>
        <ListaCabecera titulo={titulo} />
        <ListaSinOrganizacion />
      </div>
    );
  } else if (!permiso && sesion.status !== 'loading') {
    contenido = (
      <>
        <ListaCabecera titulo={titulo} />
        <ListaSinAcceso />
      </>
    );
  } else if (error) {
    contenido = (
      <div className={panel.pila}>
        <ListaCabecera titulo={titulo} />
        <ListaError error={error} onRetry={onReintentar} />
      </div>
    );
  } else if (cargando || !sesion.token) {
    contenido = (
      <div className={panel.pila} aria-busy="true">
        <ListaCabecera titulo={titulo} />
        {esqueleto ?? <Esqueleto etiqueta={`Cargando ${etiqueta.toLowerCase()}`} filas={5} />}
      </div>
    );
  } else contenido = children;
  return <ListaRoot label={etiqueta}>{contenido}</ListaRoot>;
}
