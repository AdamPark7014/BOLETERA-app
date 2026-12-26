import type { ReactNode } from 'react';
import { Glifo, type NombreGlifo } from './Glifo';

/** Encabezado de pantalla: botón de atrás opcional, título, renglón de contexto y acciones a la derecha. */
export function Cabecera({
  titulo,
  sub,
  atras,
  acciones,
  className,
  children,
}: {
  titulo: ReactNode;
  sub?: ReactNode;
  atras?: ReactNode;
  acciones?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header className={className ? `cab ${className}` : 'cab'}>
      {atras}
      <div className="tx">
        <h1>{titulo}</h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children}
      {acciones ? <div className="acc">{acciones}</div> : null}
    </header>
  );
}

export function Pildora({
  tono,
  children,
}: {
  tono?: 'ok' | 'warn' | 'bad' | 'info';
  children: ReactNode;
}) {
  return <span className={tono ? `pill ${tono}` : 'pill'}>{children}</span>;
}

/** Vacío o error de una sección, con su siguiente paso. */
export function Estado({
  glifo,
  titulo,
  error = false,
  children,
  acciones,
}: {
  glifo: NombreGlifo;
  titulo: string;
  error?: boolean;
  children?: ReactNode;
  acciones?: ReactNode;
}) {
  return (
    <section
      className={error ? 'card estado err' : 'card estado'}
      role={error ? 'alert' : undefined}
    >
      <span className="ico">
        <Glifo nombre={glifo} tam={32} />
      </span>
      <h2>{titulo}</h2>
      {children ? <p>{children}</p> : null}
      {acciones ? <div className="botones">{acciones}</div> : null}
    </section>
  );
}
