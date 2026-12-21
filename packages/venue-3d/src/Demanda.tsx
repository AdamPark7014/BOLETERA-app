'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * Dibujo bajo demanda del nivel «ligero» (GPU débil o por software). Con `frameloop="demand"` la escena solo se vuelve a dibujar
 * cuando algo cambia: una prop nueva (react-three-fiber lo pide solo), el dedo o la rueda sobre el lienzo, un vuelo de cámara
 * (las cámaras piden sus cuadros) o la inercia de los controles (drei lo pide con cada `change`). Quieta, la escena no gasta GPU.
 *
 * `senal` cambia cuando cambia algo que mueve la escena sin pasar por una prop que react-three-fiber vea (por ejemplo, la orden de
 * cámara de la app): da una ventana corta de cuadros para que se asiente.
 */
export function Demanda({ activo, senal }: { activo: boolean; senal: string }) {
  const invalidate = useThree((s) => s.invalidate);
  const el = useThree((s) => s.gl.domElement);
  const vivoHasta = useRef(0);

  const despertar = (ms: number) => {
    vivoHasta.current = Math.max(vivoHasta.current, performance.now() + ms);
    invalidate();
  };

  useEffect(() => {
    if (!activo) return;
    const alMover = () => despertar(1800);
    const eventos = ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchstart', 'touchmove', 'touchend', 'keydown'];
    for (const e of eventos) el.addEventListener(e, alMover, { passive: true });
    // Tras recuperar el contexto WebGL hay que volver a dibujar: nadie más lo pide con el dibujo bajo demanda.
    const alRestaurar = () => despertar(3000);
    el.addEventListener('webglcontextrestored', alRestaurar);
    despertar(3000);
    return () => {
      for (const e of eventos) el.removeEventListener(e, alMover);
      el.removeEventListener('webglcontextrestored', alRestaurar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, el]);

  useEffect(() => {
    if (activo) despertar(6000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, senal]);

  // Un cambio de tamaño borra el lienzo: hay que dibujarlo otra vez (y el ajuste de 1 px con que la app «despierta» el lienzo
  // en Android lo cambia dos veces). Un par de segundos de cuadros bastan para que quede en su medida final.
  const ancho = useThree((s) => s.size.width);
  const alto = useThree((s) => s.size.height);
  useEffect(() => {
    if (activo) despertar(1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, ancho, alto]);

  useFrame(() => {
    if (activo && performance.now() < vivoHasta.current) invalidate();
  });
  return null;
}

/**
 * Apaga el dibujo cuando el lienzo sale de pantalla (la app abre otra pantalla encima, la página queda oculta o el lienzo se
 * desplaza fuera) y lo reanuda al volver. Solo cuenta después de los primeros cuadros: un lienzo que aún no se ha medido no debe
 * quedarse sin dibujar su primer cuadro.
 */
export function ApagarFuera({ activo }: { activo: boolean }) {
  const el = useThree((s) => s.gl.domElement);
  const setFrameloop = useThree((s) => s.setFrameloop);
  const invalidate = useThree((s) => s.invalidate);
  const cuadros = useRef(0);
  const enPantalla = useRef(true);
  const apagado = useRef(false);

  const aplicar = () => {
    const quiere = enPantalla.current && document.visibilityState !== 'hidden';
    if (cuadros.current < 3 && !quiere) return;
    if (quiere && apagado.current) {
      apagado.current = false;
      setFrameloop('demand');
      invalidate();
    } else if (!quiere && !apagado.current) {
      apagado.current = true;
      setFrameloop('never');
    }
  };

  useEffect(() => {
    if (!activo) return;
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((entradas) => {
        const ultima = entradas[entradas.length - 1];
        if (!ultima) return;
        enPantalla.current = ultima.isIntersecting;
        aplicar();
      });
      io.observe(el);
    }
    const alVer = () => aplicar();
    document.addEventListener('visibilitychange', alVer);
    return () => {
      io?.disconnect();
      document.removeEventListener('visibilitychange', alVer);
      if (apagado.current) {
        apagado.current = false;
        setFrameloop('demand');
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, el]);

  useFrame(() => {
    if (!activo) return;
    if (cuadros.current < 3) {
      cuadros.current += 1;
      if (cuadros.current === 3) aplicar();
    }
  });
  return null;
}
