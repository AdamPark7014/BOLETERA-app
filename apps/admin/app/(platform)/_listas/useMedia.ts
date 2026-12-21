'use client';

import { useEffect, useState } from 'react';

/** `matchMedia` sin romper el servidor: devuelve `inicial` hasta que el navegador responde. */
export function useMedia(consulta: string, inicial = false): boolean {
  const [coincide, setCoincide] = useState(inicial);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const al = () => setCoincide(m.matches);
    al();
    m.addEventListener('change', al);
    return () => m.removeEventListener('change', al);
  }, [consulta]);
  return coincide;
}
