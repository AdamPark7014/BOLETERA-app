import Link from 'next/link';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

/** «Reglas y edades»: la edad mínima y las políticas del evento, tal como las publica el promotor. */
export function Reglas({
  edadMinima,
  resumenEdad,
  reembolsable,
  condicionesReembolso,
  transferible,
  reventa,
}: {
  edadMinima?: number | null;
  resumenEdad?: string | null;
  reembolsable: boolean;
  /** Lo que escribió el organizador; sin texto, la frase general. */
  condicionesReembolso?: string | null;
  transferible: boolean;
  reventa: boolean;
}) {
  const conEdad = Boolean((edadMinima && edadMinima > 0) || resumenEdad);
  return (
    <Bloque id="reglas" titulo="Reglas y edades">
      <div className={g.reglas} data-edad={conEdad ? '' : undefined}>
        {conEdad ? (
          <div className={g.edad}>
            {edadMinima && edadMinima > 0 ? <b>{edadMinima}+</b> : null}
            <p>{resumenEdad ?? `Solo mayores de ${edadMinima} años.`}</p>
          </div>
        ) : null}
        <ul className={g.politicas}>
          <li>
            <IconoModulo id="compras" tam={48} />
            <span>
              {condicionesReembolso ? (
                <span style={{ display: 'block', whiteSpace: 'pre-line' }}>
                  {condicionesReembolso}
                </span>
              ) : reembolsable ? (
                'Reembolsable según la política publicada. '
              ) : (
                'No reembolsable salvo cancelación del organizador. '
              )}
              <Link href="/terminos#reembolsos">Ver detalle</Link>
            </span>
          </li>
          <li>
            <IconoModulo id="transferencias" tam={48} />
            <span>
              {transferible
                ? 'Puedes transferir el boleto a otra persona desde tu cuenta.'
                : 'Este boleto no se puede transferir.'}
            </span>
          </li>
          <li>
            <IconoModulo id="reventa" tam={48} />
            <span>
              {reventa
                ? 'Reventa oficial disponible con QR nuevo para el comprador.'
                : 'Sin reventa oficial para este evento.'}
            </span>
          </li>
        </ul>
      </div>
    </Bloque>
  );
}
