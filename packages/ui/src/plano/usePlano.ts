'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DatosPlano, GeometriaPlano } from './tipos';

const CADA_MS = 15_000;

/**
 * Lee el plano y lo refresca solo. Si una lectura falla con datos en pantalla, se quedan los últimos y la pantalla pasa a
 * «sin conexión»: con datos viejos no se aparta ni se suelta.
 */
export function usePlano({
  clave,
  cargarGeometria,
  cargarDatos,
}: {
  clave: string;
  cargarGeometria: () => Promise<GeometriaPlano>;
  cargarDatos: () => Promise<DatosPlano>;
}) {
  const [geometria, setGeometria] = useState<GeometriaPlano | null>(null);
  const [datos, setDatos] = useState<DatosPlano | null>(null);
  // Errores aparte: que los datos lleguen no borra que el plano (la geometría) falló.
  const [errorPlano, setErrorPlano] = useState<unknown>(null);
  const [errorDatos, setErrorDatos] = useState<unknown>(null);
  const [sinConexion, setSinConexion] = useState(false);
  const [leidoEn, setLeidoEn] = useState<number | null>(null);
  const [desfase, setDesfase] = useState(0);
  const fuentes = useRef({ cargarGeometria, cargarDatos });
  fuentes.current = { cargarGeometria, cargarDatos };
  const turno = useRef(0);

  const recargar = useCallback(async () => {
    const mio = ++turno.current;
    try {
      const leido = await fuentes.current.cargarDatos();
      if (mio !== turno.current) return;
      setDatos(leido);
      setDesfase(Date.parse(leido.now) - Date.now());
      setLeidoEn(Date.now());
      setSinConexion(false);
      setErrorDatos(null);
    } catch (cause) {
      if (mio !== turno.current) return;
      setSinConexion(true);
      setErrorDatos(cause);
    }
  }, []);

  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    setErrorPlano(null);
    fuentes.current
      .cargarGeometria()
      .then((g) => vivo && setGeometria(g))
      .catch((cause: unknown) => vivo && setErrorPlano(cause));
    void recargar();
    return () => {
      vivo = false;
    };
  }, [clave, intento, recargar]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void recargar();
    }, CADA_MS);
    const volvio = () => void recargar();
    const seFue = () => setSinConexion(true);
    window.addEventListener('online', volvio);
    window.addEventListener('offline', seFue);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', volvio);
      window.removeEventListener('offline', seFue);
    };
  }, [recargar]);

  return {
    geometria,
    datos,
    error: errorPlano ?? errorDatos,
    sinConexion,
    leidoEn,
    desfase,
    recargar,
    reintentar: () => setIntento((n) => n + 1),
  };
}
