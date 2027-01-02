import Link from 'next/link';
import type { ReactNode } from 'react';
import { PasosCompra } from '@/components/PasosCompra';
import { Icono } from '@/components/tienda/Icono';
import { formatCountdown } from '@/lib/payment-window';
import s from './CabeceraCompra.module.scss';

/** Lo que queda del apartado: el mismo reloj en el carrito, el pago y la reventa. */
export function RelojCompra({
  segundos,
  etiqueta = 'Tiempo para pagar',
}: {
  segundos: number;
  etiqueta?: string;
}) {
  return (
    <div
      className={s.reloj}
      role="timer"
      aria-label={etiqueta}
      data-warn={segundos > 0 && segundos < 120 ? '' : undefined}
      data-vencido={segundos <= 0 ? '' : undefined}
    >
      <Icono nombre="reloj" tam={24} />
      <span>
        <small>Te quedan</small>
        <b>{formatCountdown(segundos)}</b>
      </span>
    </div>
  );
}

/** Encabezado de toda la compra: atrás, título, los tres pasos y lo que va a la derecha (reloj o estado). */
export function CabeceraCompra({
  volver,
  titulo,
  id,
  sub,
  paso,
  children,
}: {
  volver?: { href: string; etiqueta: string };
  titulo: string;
  id?: string;
  sub?: ReactNode;
  paso?: 1 | 2 | 3;
  children?: ReactNode;
}) {
  return (
    <header className={s.cab} data-sub={sub ? '' : undefined}>
      {volver ? (
        <Link href={volver.href} className={s.atras} aria-label={volver.etiqueta}>
          <Icono nombre="atras" tam={22} />
        </Link>
      ) : null}
      <div className={s.txt}>
        <h1 id={id}>{titulo}</h1>
      </div>
      {sub ? <p className={s.sub}>{sub}</p> : null}
      {paso ? <PasosCompra actual={paso} className={s.pasos} /> : null}
      {children ? <div className={s.lado}>{children}</div> : null}
    </header>
  );
}
