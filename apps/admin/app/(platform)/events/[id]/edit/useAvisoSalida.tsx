'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { V4Button } from '@boletera/ui';
import { Dialogo } from './componentes';

type Destino = { tipo: 'enlace'; href: string } | { tipo: 'atras' };

/**
 * Avisa antes de perder lo que se tecleó y no se guardó: al cerrar o recargar la pestaña (aviso del navegador), al
 * tocar cualquier enlace del panel que saque de esta pantalla y al volver con «atrás» (cuadro propio con
 * «Seguir editando» / «Salir sin guardar»).
 */
export function useAvisoSalida(
  hayCambios: boolean,
  /** La sección vive en `?seccion=`: cambiar de pestaña del evento también pierde lo escrito. */
  { porSeccion = false }: { porSeccion?: boolean } = {}
) {
  const router = useRouter();
  const [destino, setDestino] = useState<Destino | null>(null);
  const liberado = useRef(false);
  // Entrada de historial que se agrega una sola vez para poder atajar «atrás» (queda en la misma dirección).
  const centinela = useRef(false);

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
      const mismaRuta = url.pathname === window.location.pathname;
      if (mismaRuta && (!porSeccion || url.search === window.location.search)) return;
      evento.preventDefault();
      evento.stopPropagation();
      setDestino({ tipo: 'enlace', href: `${url.pathname}${url.search}${url.hash}` });
    };
    // «Atrás»: el navegador retrocede a la copia de esta misma pantalla; se vuelve a poner el centinela y se pregunta.
    if (!centinela.current) {
      centinela.current = true;
      window.history.pushState(window.history.state, '', window.location.href);
    }
    const alVolver = () => {
      if (liberado.current) return;
      window.history.pushState(window.history.state, '', window.location.href);
      setDestino({ tipo: 'atras' });
    };
    window.addEventListener('beforeunload', antesDeCerrar);
    window.addEventListener('popstate', alVolver);
    document.addEventListener('click', alTocar, true);
    return () => {
      window.removeEventListener('beforeunload', antesDeCerrar);
      window.removeEventListener('popstate', alVolver);
      document.removeEventListener('click', alTocar, true);
    };
  }, [hayCambios, porSeccion]);

  const seguir = useCallback(() => setDestino(null), []);
  const salir = useCallback(() => {
    const adonde = destino;
    liberado.current = true;
    setDestino(null);
    if (adonde?.tipo === 'enlace') router.push(adonde.href);
    // Dos pasos atrás: el centinela y la copia de esta pantalla.
    else if (adonde?.tipo === 'atras') window.history.go(centinela.current ? -2 : -1);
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
