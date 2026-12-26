'use client';

/**
 * Qué pantallas de la caja se le enseñan a esta cuenta: los módulos que manda `GET auth/me`, de la tabla única de
 * `@boletera/shared`. Mientras llegan, o sin señal, sale la misma tabla por el rol. Quien autoriza es la API.
 */
import { useEffect, useMemo, useState } from 'react';
import { modulosDe, type Modulo } from '@boletera/shared';
import { apiJson, getTaquillaToken } from './auth';

/** El módulo de cada pantalla. Las que no están aquí (plano, soporte, ajustes) no son un módulo. */
const MODULO_DE: Readonly<Record<string, Modulo>> = {
  '/venta': 'taquilla.vender',
  '/corte': 'taquilla.vender',
  '/willcall': 'taquilla.entregar',
  '/buscar': 'taquilla.entregar',
  '/acceso': 'puerta.escanear',
};

export function puedeAbrir(href: string, modulos: readonly Modulo[]): boolean {
  const modulo = MODULO_DE[href];
  return !modulo || modulos.includes(modulo);
}

/** Una sola petición por sesión, aunque la pidan la barra, el armazón y la pantalla. */
let pedido: { token: string; modulos: Promise<readonly Modulo[] | null> } | null = null;

function delServidor(): Promise<readonly Modulo[] | null> {
  const token = getTaquillaToken();
  if (!token) return Promise.resolve(null);
  if (pedido?.token !== token) {
    const modulos = apiJson<{ modules?: Modulo[] }>('/auth/me', {}, { reauth: false })
      .then((yo) => yo.modules ?? null)
      .catch(() => {
        pedido = null;
        return null;
      });
    pedido = { token, modulos };
  }
  return pedido.modulos;
}

/** `null` mientras no se sabe quién es: todavía no se esconde nada. */
export function useModulos(role: string | null): readonly Modulo[] | null {
  const [mios, setMios] = useState<readonly Modulo[] | null>(null);
  useEffect(() => {
    let vivo = true;
    void delServidor().then((modulos) => {
      if (vivo && modulos) setMios(modulos);
    });
    return () => {
      vivo = false;
    };
  }, []);
  const porRol = useMemo(() => (role === null ? null : modulosDe(role)), [role]);
  return mios ?? porRol;
}
