'use client';

import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { destinoAlAbrir } from '@/lib/tienda/desplazamiento';

// «Atrás» y «adelante» dejan la página donde estaba; un clic o una tecla después ya es una navegación nueva.
let porHistorial = false;
if (typeof window !== 'undefined') {
  const nueva = () => {
    porHistorial = false;
  };
  window.addEventListener('popstate', () => {
    porHistorial = true;
  });
  window.addEventListener('click', nueva, true);
  window.addEventListener('keydown', nueva, true);
}

const sinCambios = () => () => undefined;

/** Al llegar desde otra pantalla, la ficha abre arriba (o en la sección que pida el `#` del enlace). */
export function AbrirArriba() {
  // En la hidratación de una carga completa React usa el valor del servidor; al navegar dentro de la app, el otro.
  const enNavegador = useSyncExternalStore(
    sinCambios,
    () => true,
    () => false
  );
  const [navegando] = useState(enNavegador);
  useLayoutEffect(() => {
    const destino = destinoAlAbrir({ navegando, porHistorial, hash: window.location.hash });
    if (destino.tipo === 'quieta') return;
    const ancla = destino.tipo === 'ancla' ? document.getElementById(destino.id) : null;
    if (ancla) ancla.scrollIntoView({ behavior: 'instant', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [navegando]);
  return null;
}
