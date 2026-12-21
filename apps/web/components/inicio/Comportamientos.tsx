'use client';

import { useEffect, useLayoutEffect } from 'react';
import { ATRIBUTO_TEMA, aplicarTema, temaGuardado } from './tema';

/**
 * Lo que la página hace sola y no pinta nada: reaparecer al desplazar, la luz que sigue al cursor en las tarjetas y el
 * tema. Va dentro del contenido ya cargado para que los elementos existan cuando se observan.
 */
export function Comportamientos() {
  // Antes de pintar: al volver al Inicio desde otra pantalla el script de <head> no corre otra vez.
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.classList.add('bt-js');
    aplicarTema(temaGuardado());
    return () => html.removeAttribute(ATRIBUTO_TEMA);
  }, []);

  useEffect(() => {
    const todos = Array.from(document.querySelectorAll<HTMLElement>('[data-rv]'));
    const mostrar = (el: Element) => el.setAttribute('data-in', '');
    const estatico = location.search.includes('estatico');
    let io: IntersectionObserver | null = null;
    if (!estatico && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entradas) =>
          entradas.forEach((e) => {
            if (e.isIntersecting) {
              mostrar(e.target);
              io?.unobserve(e.target);
            }
          }),
        { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }
      );
      todos.forEach((el) => io?.observe(el));
    } else {
      todos.forEach(mostrar);
    }
    const imprimir = () => todos.forEach(mostrar);
    window.addEventListener('beforeprint', imprimir);

    // Luz que sigue al cursor: solo con ratón (en táctil no hay «pasar por encima»).
    const fino = matchMedia('(hover: hover) and (pointer: fine)').matches;
    let cuadro = 0;
    let ultimo: PointerEvent | null = null;
    const mover = (e: PointerEvent) => {
      ultimo = e;
      if (cuadro) return;
      cuadro = requestAnimationFrame(() => {
        cuadro = 0;
        const objetivo = (ultimo?.target as Element | null)?.closest<HTMLElement>('[data-spot]');
        if (!objetivo || !ultimo) return;
        const r = objetivo.getBoundingClientRect();
        objetivo.style.setProperty(
          '--px',
          `${(((ultimo.clientX - r.left) / r.width) * 100).toFixed(1)}%`
        );
        objetivo.style.setProperty(
          '--py',
          `${(((ultimo.clientY - r.top) / r.height) * 100).toFixed(1)}%`
        );
      });
    };
    if (fino) document.addEventListener('pointermove', mover, { passive: true });

    return () => {
      io?.disconnect();
      window.removeEventListener('beforeprint', imprimir);
      document.removeEventListener('pointermove', mover);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, []);

  return null;
}
