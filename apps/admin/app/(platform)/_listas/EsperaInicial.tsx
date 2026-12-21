import { Fragment, type ReactNode } from 'react';

/**
 * Mientras llega la primera carga, los bloques de la lista (aviso, resumen y tabla) viven en un contenedor aparte; al
 * terminar se montan de nuevo ya con sus datos. Así nada que ya estaba en pantalla se corre cuando aparece el aviso o
 * cambia la altura del resumen (salto de diseño al cargar): lo que entra es nuevo, no un bloque desplazado.
 */
export function EsperaInicial({
  esperando,
  children,
}: {
  esperando: boolean;
  children: ReactNode;
}) {
  return esperando ? (
    <div key="espera" aria-busy="true">
      {children}
    </div>
  ) : (
    <Fragment key="listo">{children}</Fragment>
  );
}
