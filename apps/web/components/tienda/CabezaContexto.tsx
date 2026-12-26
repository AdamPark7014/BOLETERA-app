'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * El encabezado y el pie de la tienda en grande, ya armados en el servidor (el layout los pone una sola vez). Las
 * pantallas de siempre —también las que corren en el navegador, como Mis boletos— los piden aquí: con la tienda en
 * grande apagada no hay nada y sale el encabezado de siempre.
 */
type Piezas = { cabeza: ReactNode; pie: ReactNode };

const Contexto = createContext<Piezas | null>(null);

export function CabezaProvider({ cabeza, pie, children }: Piezas & { children: ReactNode }) {
  return <Contexto.Provider value={{ cabeza, pie }}>{children}</Contexto.Provider>;
}

export const useCabezaGrande = () => useContext(Contexto);
