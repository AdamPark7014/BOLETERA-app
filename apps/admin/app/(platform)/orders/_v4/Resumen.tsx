'use client';

import Link from 'next/link';
import { V4Icon, V4Skeleton } from '@boletera/ui';
import { cuenta, pesosDeCentavos } from '../../_listas/dinero';
import { desglosePendientes, type Pendientes } from './ordenes';
import s from './ordenes.module.scss';

export type CifraVenta = { centavos: number; ordenes: number };

/** Aviso rojo: dinero cobrado sin boletos. Lo urgente va primero y se puede tocar. */
export function AvisoSinBoletos({ cantidad, onVer }: { cantidad: number; onVer: () => void }) {
  if (cantidad <= 0) return null;
  return (
    <div className={s.aviso} role="status">
      <span className={s.avisoIcono} aria-hidden="true">
        <V4Icon name="ticket" size={24} weight="fill" />
      </span>
      <div className={s.avisoTexto}>
        <h2>
          {cantidad === 1
            ? '1 orden cobrada sin boletos'
            : `${cuenta(cantidad)} órdenes cobradas sin boletos`}
        </h2>
        <p>El cobro entró pero no se pudieron emitir los boletos: hay que devolver el dinero.</p>
      </div>
      <button type="button" className={s.avisoAccion} onClick={onVer}>
        {cantidad === 1 ? 'Resolver' : 'Ver cuáles'}
        <V4Icon name="caret-right" size={16} />
      </button>
    </div>
  );
}

/**
 * Tres cifras que se leen de un vistazo: hoy, venta de 30 días (la misma de Reportes) y lo que pide acción.
 * Una celda sin dato (sin permiso o sin respuesta) no se pinta: nunca un cero inventado.
 */
export function ResumenOrdenes({
  hoy,
  ventas,
  pendientes,
  cargando,
  onAccion,
}: {
  hoy: CifraVenta | null;
  ventas: CifraVenta | null;
  pendientes: Pendientes | null;
  cargando: boolean;
  onAccion: () => void;
}) {
  if (cargando) {
    return (
      <div className={s.resumen} aria-busy="true" aria-label="Cargando el resumen">
        {[0, 1, 2].map((i) => (
          <div key={i} className={s.celda}>
            <V4Skeleton width={90} height={12} />
            <V4Skeleton width="60%" height={30} />
            <V4Skeleton width="45%" height={12} />
          </div>
        ))}
      </div>
    );
  }
  if (!hoy && !ventas && !pendientes) return null;
  const desglose = pendientes ? desglosePendientes(pendientes) : '';
  const hayAccion = !!pendientes && pendientes.total > 0;
  return (
    <div className={s.resumen} role="group" aria-label="Resumen de órdenes">
      {hoy ? (
        <div className={s.celda}>
          <span className={s.celdaEt}>Hoy</span>
          <span className={s.celdaCifra}>{pesosDeCentavos(hoy.centavos)}</span>
          <span className={s.celdaNota}>
            {hoy.ordenes === 1 ? '1 orden' : `${cuenta(hoy.ordenes)} órdenes`}
          </span>
        </div>
      ) : null}
      {ventas ? (
        <Link href="/reports" className={s.celda}>
          <span className={s.celdaEt}>Venta de 30 días</span>
          <span className={s.celdaCifra}>{pesosDeCentavos(ventas.centavos)}</span>
          <span className={s.celdaNota}>
            {ventas.ordenes === 1 ? '1 orden' : `${cuenta(ventas.ordenes)} órdenes`}
          </span>
        </Link>
      ) : null}
      {pendientes ? (
        hayAccion ? (
          <button type="button" className={`${s.celda} ${s.celdaAccion}`} onClick={onAccion}>
            <span className={s.celdaEt}>Requieren acción</span>
            <span className={`${s.celdaCifra} ${s.cifraAccion}`}>{cuenta(pendientes.total)}</span>
            <span className={s.celdaNota}>{desglose}</span>
            <V4Icon name="arrow-right" size={20} className={s.flecha} />
          </button>
        ) : (
          <div className={s.celda}>
            <span className={s.celdaEt}>Requieren acción</span>
            <span className={`${s.celdaCifra} ${s.cifraBien}`}>0</span>
            <span className={s.celdaNota}>Todo al corriente</span>
          </div>
        )
      ) : null}
    </div>
  );
}
