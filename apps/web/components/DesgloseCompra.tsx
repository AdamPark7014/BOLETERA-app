import type { ReactNode } from 'react';
import s from './DesgloseCompra.module.scss';

export type RenglonDesglose = {
  clave: string;
  texto: string;
  valor: ReactNode;
  /** Su importe ya va dentro de otro renglón: no se suma. */
  informativa?: boolean;
};

/** Renglones del precio: los mismos en el carrito, el pago, la orden y la reventa. */
export function RenglonesCompra({
  renglones,
  children,
}: {
  renglones: RenglonDesglose[];
  children?: ReactNode;
}) {
  return (
    <dl className={s.renglones}>
      {renglones.map((r) => (
        <div key={r.clave} data-info={r.informativa ? '' : undefined}>
          <dt>{r.texto}</dt>
          <dd>{r.valor}</dd>
        </div>
      ))}
      {children}
    </dl>
  );
}

/** El desglose completo, con su total. */
export function DesgloseCompra({
  renglones,
  total,
  etiqueta = 'Total a pagar',
  nota,
}: {
  renglones: RenglonDesglose[];
  total?: ReactNode;
  etiqueta?: string;
  nota?: string;
}) {
  return (
    <div className={s.desglose}>
      <RenglonesCompra renglones={renglones} />
      {total != null ? (
        <p className={s.total}>
          <span>
            <b>{etiqueta}</b>
            {nota ? <small>{nota}</small> : null}
          </span>
          <strong aria-live="polite">{total}</strong>
        </p>
      ) : null}
    </div>
  );
}
