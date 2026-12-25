import type { ReactNode } from 'react';
import { AbrirArriba } from '@/app/events/[slug]/AbrirArriba';
import { fuentesInicio } from '@/components/inicio/fuentes';
import { RecordarEvento } from './Anticipo';
import { Hojas } from './Hojas';
import { Sprite } from './iconos';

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
      <Hojas />
      {/* Sin esto, al tocar un enlace a media página, artista y recinto abrían a media página. */}
      <AbrirArriba />
      <RecordarEvento />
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
      <Hojas />
      <RecordarEvento />
      {iconos ? <Sprite /> : null}
      {children}
    </div>
  );
}
