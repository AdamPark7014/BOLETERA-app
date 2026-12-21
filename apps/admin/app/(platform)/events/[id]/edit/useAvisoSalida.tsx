'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { V4Button } from '@boletera/ui';
import { Dialogo } from './componentes';

/**
 * Avisa antes de perder lo que se tecleó y no se guardó: al cerrar o recargar la pestaña (aviso del navegador) y al
 * tocar cualquier enlace del panel que saque de esta pantalla (cuadro propio con «Seguir editando» / «Salir sin guardar»).
 */
export function useAvisoSalida(hayCambios: boolean) {
  const router = useRouter();
  const [destino, setDestino] = useState<string | null>(null);
  const liberado = useRef(false);

  useEffect(() => {
    if (!hayCambios) return;
    liberado.current = false;
    const antesDeCerrar = (evento: BeforeUnloadEvent) => {
      if (liberado.current) return;
      evento.preventDefault();
      // Los navegadores ignoran el texto, pero algunos piden que `returnValue` exista.
      evento.returnValue = '';
    };
    const alTocar = (evento: MouseEvent) => {
      if (liberado.current || evento.defaultPrevented || evento.button !== 0) return;
      if (evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      const objetivo = evento.target instanceof Element ? evento.target : null;
      const enlace = objetivo?.closest<HTMLAnchorElement>('a[href]');
      if (
        !enlace ||
        (enlace.target && enlace.target !== '_self') ||
        enlace.hasAttribute('download')
      ) {
        return;
      }
      let url: URL;
      try {
        url = new URL(enlace.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Mismo lugar (otra pestaña de esta misma pantalla o un ancla): no se pierde nada.
      if (url.pathname === window.location.pathname) return;
      evento.preventDefault();
      evento.stopPropagation();
      setDestino(`${url.pathname}${url.search}${url.hash}`);
    };
    window.addEventListener('beforeunload', antesDeCerrar);
    document.addEventListener('click', alTocar, true);
    return () => {
      window.removeEventListener('beforeunload', antesDeCerrar);
      document.removeEventListener('click', alTocar, true);
    };
  }, [hayCambios]);

  const seguir = useCallback(() => setDestino(null), []);
  const salir = useCallback(() => {
    const adonde = destino;
    liberado.current = true;
    setDestino(null);
    if (adonde) router.push(adonde);
  }, [destino, router]);

  const dialogo =
    destino !== null ? (
      <Dialogo
        titulo="Tienes cambios sin guardar"
        descripcion="Si sales ahora se pierde lo que cambiaste en esta pantalla."
        onCerrar={seguir}
        pie={
          <>
            <V4Button variant="ghost" onClick={salir}>
              Salir sin guardar
            </V4Button>
            <V4Button variant="primary" onClick={seguir} data-foco="">
              Seguir editando
            </V4Button>
          </>
        }
      />
    ) : null;

  return { dialogo };
}
