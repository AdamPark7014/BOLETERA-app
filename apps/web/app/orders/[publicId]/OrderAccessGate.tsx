'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TicketState } from '@boletera/ui';
import { ConfirmEmailNotice } from '@/app/cuenta/ConfirmEmailNotice';
import { getStoredUser } from '@/lib/auth';
import { CabeceraCompra } from '@/components/CabeceraCompra';
import { SiteHeader } from '@/components/SiteHeader';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import t from '@/components/tienda/tienda.module.scss';
import { tonoDe } from '@/lib/tienda/arte';
import c from './compra.module.scss';

/**
 * Pantalla para el 403 de una orden.
 *
 * `publicId` dejó de abrir la orden: hace falta el `accessToken` del correo o
 * una sesión con el correo del comprador. Un 403 crudo deja al comprador
 * pensando que perdió sus boletos, cuando lo que le falta es abrir el enlace
 * correcto. Se le dice exactamente eso y se le dan las dos salidas.
 */
export function OrderAccessGate({
  publicId,
  reason = 'forbidden',
  message,
  onVerified,
}: {
  publicId: string;
  reason?: 'forbidden' | 'verify' | 'not-found' | 'error';
  message?: string;
  onVerified?: () => void;
}) {
  const notFound = reason === 'not-found';
  const failed = reason === 'error';
  const [email, setEmail] = useState('');
  useEffect(() => setEmail(getStoredUser()?.email ?? ''), []);
  const verify = reason === 'verify' && !!email;
  // Con sesión abierta, pedir que la inicie confunde: la compra es de otro correo.
  const ajena = !notFound && !failed && !verify && !!email;

  return (
    <>
      <SiteHeader />
      <TiendaRaiz tono={tonoDe(null)}>
        <main id="contenido" tabIndex={-1} className={c.pagina}>
          <div className={`${t.envoltura} ${c.cab}`}>
            <CabeceraCompra
              volver={{ href: '/cuenta', etiqueta: 'Ir a Mis boletos' }}
              titulo="Tu compra"
            />
          </div>
          <div className={`${t.envoltura} ${c.sinAcceso}`}>
            <TicketState
              kind={failed ? 'error' : 'empty'}
              icon={
                <IconoModulo
                  id={notFound ? 'compras' : failed ? 'soporte' : 'seguridad'}
                  tam={96}
                />
              }
              title={
                notFound
                  ? 'No encontramos esa compra'
                  : failed
                    ? 'No pudimos cargar tu compra'
                    : verify
                      ? 'Falta confirmar tu correo'
                      : ajena
                        ? 'Esta compra es de otra cuenta'
                        : 'Inicia sesión para ver tus boletos'
              }
              body={
                notFound
                  ? 'Revisa el enlace de tu correo de confirmación.'
                  : failed
                    ? (message ?? 'Intenta de nuevo en unos segundos.')
                    : verify
                      ? 'Confírmalo para ver esta compra, o abre el enlace de tu correo de compra.'
                      : ajena
                        ? [
                            'Entraste con ',
                            // En su renglón: junto al texto se partía a media dirección.
                            <span key="correo" className={c.sinAccesoCorreo}>
                              {email}
                            </span>,
                            'Usa el correo con el que compraste o abre el enlace de tu correo.',
                          ]
                        : 'Usa el correo con el que compraste o abre el enlace de tu correo.'
              }
              action={
                <div className={c.sinAccesoAcc}>
                  {verify ? null : notFound || failed || ajena ? (
                    <Link href="/cuenta" className="bt-action">
                      Ir a Mis boletos
                    </Link>
                  ) : (
                    <Link
                      href={`/login?next=${encodeURIComponent(`/orders/${publicId}`)}`}
                      className={`${t.btn} ${t.tinta}`}
                    >
                      Entrar
                    </Link>
                  )}
                  <Link href="/ayuda" className="bt-action">
                    Ayuda
                  </Link>
                </div>
              }
            />
            {verify ? <ConfirmEmailNotice email={email} onVerified={() => onVerified?.()} /> : null}
          </div>
        </main>
      </TiendaRaiz>
    </>
  );
}
