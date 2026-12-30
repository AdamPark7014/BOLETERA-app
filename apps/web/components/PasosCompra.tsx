import { Icono } from '@/components/tienda/Icono';
import s from './PasosCompra.module.scss';

const PASOS = ['Asientos', 'Pago', 'Boletos'] as const;

/** Los tres pasos de la compra, iguales en el carrito, el pago y la orden. */
export function PasosCompra({ actual, className = '' }: { actual: 1 | 2 | 3; className?: string }) {
  return (
    <ol className={`${s.pasos} ${className}`} aria-label="Pasos de la compra">
      {PASOS.map((nombre, i) => {
        const n = i + 1;
        const hecho = n < actual;
        const aqui = n === actual;
        return (
          <li
            key={nombre}
            data-ok={hecho ? '' : undefined}
            data-on={aqui ? '' : undefined}
            aria-current={aqui ? 'step' : undefined}
          >
            <b>{hecho ? <Icono nombre="check" tam={14} /> : n}</b>
            {nombre}
          </li>
        );
      })}
    </ol>
  );
}
