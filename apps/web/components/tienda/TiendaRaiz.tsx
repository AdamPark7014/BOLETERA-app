import type { CSSProperties, ReactNode } from 'react';
import { fuentesTienda } from './fuentes';
import s from './tienda.module.scss';

/**
 * Raíz de las pantallas de compra (Evento, Elegir lugares y Pago): trae los tokens, la letra y el matiz del evento
 * (`--ev-h`, `--ev-k`). Todo lo demás de la tienda queda fuera de este alcance.
 */
export function TiendaRaiz({
  tono,
  children,
  className,
}: {
  tono: { h: number; k: number };
  children: ReactNode;
  className?: string;
}) {
  const estilo = { '--ev-h': tono.h, '--ev-k': tono.k } as CSSProperties;
  return (
    <div
      className={[fuentesTienda, s.raiz, className].filter(Boolean).join(' ')}
      style={estilo}
      data-tienda=""
    >
      {children}
    </div>
  );
}
