import type { InputHTMLAttributes, ReactNode } from 'react';
import c from './comun.module.scss';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  id: string;
  etiqueta: string;
  /** Texto de error: pinta el campo en rojo y se anuncia a los lectores de pantalla. */
  error?: string;
  /** Pista debajo del campo mientras no hay error. */
  ayuda?: string;
  /** Algo a la derecha de la etiqueta («Olvidé la contraseña»). */
  lado?: ReactNode;
  /** Botón dentro del campo (el «Ver» de la contraseña). */
  boton?: ReactNode;
};

/** Campo de la tienda: etiqueta arriba, borde de 1.5 px y mensaje debajo. Misma pieza en Entrar, pagos y datos. */
export function Campo({ id, etiqueta, error, ayuda, lado, boton, className, ...input }: Props) {
  const mensaje = error ?? ayuda;
  const campo = (
    <input
      id={id}
      aria-invalid={error ? true : undefined}
      aria-describedby={mensaje ? `${id}-msg` : undefined}
      className={className}
      {...input}
    />
  );
  return (
    <div className={`${c.fld} ${error ? c.err : ''}`}>
      <span className={c.flR}>
        <label htmlFor={id}>{etiqueta}</label>
        {lado}
      </span>
      {boton ? (
        <div className={c.pw}>
          {campo}
          {boton}
        </div>
      ) : (
        campo
      )}
      {mensaje ? (
        <small id={`${id}-msg`} role={error ? 'alert' : undefined}>
          {mensaje}
        </small>
      ) : null}
    </div>
  );
}

export { c as comun };
