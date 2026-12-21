'use client';

import { PagoCheckout, type ConfigPago } from '@/components/inicio/PagoCheckout';
import tarjetas from '../../../membresias/membresias.module.scss';
import type { SeasonCheckoutStatus } from '../../types';

const CONFIG: ConfigPago<SeasonCheckoutStatus> = {
  titulo: 'Pago de abono',
  migas: { etiqueta: 'Abonos', href: '/abonos' },
  ruta: 'season/checkout',
  rutaPantalla: (id) => `/abonos/pago/${id}`,
  alCompletar: '/abonos?comprado=1',
  descripcion: (c) => `${c.passName}${c.quantity > 1 ? ` · ${c.quantity} abonos` : ''}`,
  textos: {
    sinCompra: 'No encontramos esta compra en tu cuenta.',
    verMas: 'Ver abonos',
    activaSola:
      'Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. El abono se activa solo cuando el banco acredita el pago.',
    activaSolaOxxo:
      'Paga el importe exacto en cualquier OXXO con esta referencia. El abono se activa solo cuando se acredita el pago.',
    demoActivar:
      'Pasarela en demostración: el cargo no cobra. Simula la confirmación del banco para activar tu abono.',
    sinActivar:
      'El cobro entró pero no pudimos activar el abono (se agotó mientras pagabas). Te devolvemos el dinero; te escribimos por correo.',
  },
  lateral: (c) =>
    c
      ? {
          arte: (
            <div className={`${tarjetas.abSt} ${tarjetas.mini}`} aria-hidden="true">
              <div className={tarjetas.abTk}>
                <span>ABONO</span>
                {c.quantity > 1 ? <b>×{c.quantity}</b> : null}
                <i />
                <em>{c.passName}</em>
              </div>
            </div>
          ),
          nombre: c.passName,
          detalle: c.quantity === 1 ? '1 abono' : `${c.quantity} abonos`,
        }
      : null,
};

/** Pago de un abono: lee el estado de la compra y espera la confirmación del banco. */
export default function AbonoPagoPage() {
  return <PagoCheckout config={CONFIG} />;
}
