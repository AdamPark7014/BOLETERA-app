'use client';

import { PagoCheckout, type ConfigPago } from '@/components/inicio/PagoCheckout';
import { TarjetaMembresia } from '@/components/inicio/TarjetaMembresia';
import { periodLabel, type CheckoutStatus } from '../../types';

const CONFIG: ConfigPago<CheckoutStatus> = {
  titulo: 'Pago de membresía',
  migas: { etiqueta: 'Membresías', href: '/membresias' },
  ruta: 'memberships/checkout',
  rutaPantalla: (id) => `/membresias/pago/${id}`,
  alCompletar: '/cuenta?tab=membresia&membresia=activa',
  descripcion: (c) =>
    `${c.planName}${c.billingPeriod ? ` · ${periodLabel(c.billingPeriod)}` : ''}${
      c.kind === 'RENEWAL' ? ' · Renovación' : ''
    }`,
  textos: {
    sinCompra: 'No encontramos esta compra en tu cuenta.',
    verMas: 'Ver planes',
    activaSola:
      'Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. La membresía se activa sola cuando el banco acredita el pago.',
    activaSolaOxxo:
      'Paga el importe exacto en cualquier OXXO con esta referencia. La membresía se activa sola cuando se acredita el pago.',
    demoActivar:
      'Pasarela en demostración: el cargo no cobra. Simula la confirmación del banco para activar tu membresía.',
    sinActivar:
      'El cobro entró pero no pudimos activar la membresía (el plan se llenó o cambió). Te devolvemos el dinero; te escribimos por correo.',
  },
  lateral: (c) =>
    c
      ? {
          arte: <TarjetaMembresia nombrePlan={c.planName} />,
          nombre: c.planName,
          detalle: c.billingPeriod ? periodLabel(c.billingPeriod) : '',
        }
      : null,
};

/** Pago de una membresía: lee el estado de la compra y espera la confirmación del banco. */
export default function MembresiaPagoPage() {
  return <PagoCheckout config={CONFIG} />;
}
