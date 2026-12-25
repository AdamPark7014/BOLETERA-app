import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/**
 * Nivel ligero (teléfono): densidad de píxeles 1 mientras el dedo mueve la escena y hasta 2 cuando se queda quieta.
 * Así gira fluido y, al soltar, se ve nítido en la pantalla de 3x del iPhone sin cargar la memoria todo el tiempo.
 */
export function DensidadAdaptativa({
  activo,
  alCambiar,
  tope = 2,
}: {
  activo: boolean;
  /** El Canvas toma la densidad de su prop `dpr`: quien lo monta la guarda en su estado. */
  alCambiar: (dpr: number) => void;
  tope?: number;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!activo || typeof window === 'undefined') return;
    const nitida = Math.max(1, Math.min(tope, window.devicePixelRatio || 1));
    const lienzo = gl.domElement;
    let reposo: ReturnType<typeof setTimeout> | undefined;
    const aNitida = () => {
      alCambiar(nitida);
      invalidate();
    };
    const mover = () => {
      if (reposo) clearTimeout(reposo);
      alCambiar(1);
    };
    const soltar = () => {
      if (reposo) clearTimeout(reposo);
      reposo = setTimeout(aNitida, 350);
    };
    aNitida();
    lienzo.addEventListener('pointerdown', mover, { passive: true });
    lienzo.addEventListener('touchstart', mover, { passive: true });
    lienzo.addEventListener('wheel', mover, { passive: true });
    window.addEventListener('pointerup', soltar, { passive: true });
    window.addEventListener('touchend', soltar, { passive: true });
    lienzo.addEventListener('wheel', soltar, { passive: true });
    return () => {
      if (reposo) clearTimeout(reposo);
      lienzo.removeEventListener('pointerdown', mover);
      lienzo.removeEventListener('touchstart', mover);
      lienzo.removeEventListener('wheel', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('touchend', soltar);
      lienzo.removeEventListener('wheel', soltar);
    };
  }, [activo, tope, gl, alCambiar, invalidate]);
  return null;
}
