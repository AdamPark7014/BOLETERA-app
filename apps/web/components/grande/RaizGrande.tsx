import type { ReactNode } from 'react';
import { fuentesInicio } from '@/components/inicio/fuentes';
import { Sprite } from './iconos';
import './maqueta.css';
import './listas.css';
import './extra.css';

/** Envuelve una pantalla de la tienda en grande: hoja de la maqueta, letra precargada e íconos. */
export function RaizGrande({
  pagina,
  children,
}: {
  pagina: 'portada' | 'interior';
  children: ReactNode;
}) {
  return (
    <div className={`btg con-tabbar ${fuentesInicio}`} data-pagina={pagina}>
      <Sprite />
      {children}
    </div>
  );
}

/** Solo el encabezado (o el pie) de la maqueta sobre una pantalla que tiene su propio diseño, como la ficha. */
export function TrozoGrande({
  children,
  iconos = true,
}: {
  children: ReactNode;
  /** `false` cuando otro trozo de la misma página ya puso los íconos. */
  iconos?: boolean;
}) {
  return (
    <div className={`btg btg-trozo ${fuentesInicio}`} data-pagina="interior">
      {iconos ? <Sprite /> : null}
      {children}
    </div>
  );
}
