'use client';

import { useEffect, useState } from 'react';
import { adminApi } from '@/lib/api';
import { lista, rec, texto } from './leer';

export type ArteDeEvento = { artwork: unknown; imagen: string | null };

const VIGENCIA_MS = 60_000;
let guardado: { token: string; en: number; mapa: Map<string, ArteDeEvento> } | null = null;

/**
 * Arte de cada evento por id, para pintar la portada junto a una orden (el listado de órdenes solo trae el título).
 * Una sola petición a `GET /admin/events`, silenciosa: si falla o no hay permiso, las filas usan el respaldo con el
 * tema del evento. Se recuerda un minuto para no repetirla al cambiar de filtro o de pantalla.
 */
export function useArteEventos(token: string | null, activo: boolean): Map<string, ArteDeEvento> {
  const [mapa, setMapa] = useState<Map<string, ArteDeEvento>>(() =>
    guardado && guardado.token === token ? guardado.mapa : new Map()
  );

  useEffect(() => {
    if (!token || !activo) return;
    if (guardado && guardado.token === token && Date.now() - guardado.en < VIGENCIA_MS) {
      setMapa(guardado.mapa);
      return;
    }
    let vivo = true;
    adminApi<unknown>('/admin/events', token, { silent: true })
      .then((payload) => {
        const nuevo = new Map<string, ArteDeEvento>();
        for (const x of lista(payload)) {
          const e = rec(x);
          const id = texto(e.id);
          if (id) nuevo.set(id, { artwork: e.artwork ?? null, imagen: texto(e.image) });
        }
        guardado = { token, en: Date.now(), mapa: nuevo };
        if (vivo) setMapa(nuevo);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [token, activo]);

  return mapa;
}
