'use client';

import Link from 'next/link';
import { V4Card } from '@boletera/ui';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { cuenta } from '../../_listas/dinero';
import { diaMesDeClave, type Tira } from './eventos';
import s from './eventos.module.scss';

const LARGO_MES: Record<string, string> = {
  ENE: 'enero',
  FEB: 'febrero',
  MAR: 'marzo',
  ABR: 'abril',
  MAY: 'mayo',
  JUN: 'junio',
  JUL: 'julio',
  AGO: 'agosto',
  SEP: 'septiembre',
  OCT: 'octubre',
  NOV: 'noviembre',
  DIC: 'diciembre',
};

/**
 * «Próximas fechas»: 28 días desde hoy con la portada de cada evento (anillo con su color), «+N» si hay varios el mismo
 * día y, al final, cuántos quedan después. Toda la tira es de eventos reales; un día sin eventos no se inventa nada.
 */
export function ProximasFechas({ tira }: { tira: Tira }) {
  return (
    <V4Card className={s.tiraCard} aria-labelledby="ev-tira">
      <header className={s.tiraCabeza}>
        <h2 id="ev-tira">Próximas fechas</h2>
        <span>
          {diaMesDeClave(tira.desde)} – {diaMesDeClave(tira.hasta)} ·{' '}
          {tira.enVentana === 1 ? '1 evento' : `${cuenta(tira.enVentana)} eventos`}
        </span>
      </header>
      <div className={s.tiraScroll}>
        <div className={s.tira} role="list" aria-label="Próximos 28 días">
          {tira.dias.map((d, i) => {
            const primero = d.eventos[0];
            const extra = d.eventos.length - 1;
            const mesLargo = d.mes ? (LARGO_MES[d.mes] ?? d.mes.toLowerCase()) : '';
            const etiqueta = primero
              ? `${d.dia} de ${mesLargo || ''}${d.esHoy ? ', hoy' : ''}: ${primero.titulo}${extra > 0 ? ` y ${extra} más` : ''}`
              : `${d.dia}${d.esHoy ? ', hoy' : ''}, sin eventos`;
            const clases = [
              s.dia,
              d.finDeSemana ? s.finde : '',
              d.esHoy ? s.hoy : '',
              primero ? s.conEvento : '',
            ]
              .filter(Boolean)
              .join(' ');
            const contenido = (
              <>
                {primero ? (
                  <span
                    className={s.anillo}
                    style={{ ['--v4-ev-h' as string]: matizDeEvento(primero.artwork) }}
                  >
                    <span className={s.anilloArte}>
                      <EventoArte
                        artwork={primero.artwork}
                        imagen={primero.imagen}
                        variante="icon"
                        sizes="40px"
                        ancho={40}
                        circulo
                      />
                    </span>
                    {extra > 0 ? <span className={s.mas}>+{extra}</span> : null}
                  </span>
                ) : null}
                <b>{d.dia}</b>
                {d.esHoy ? <small>HOY</small> : null}
              </>
            );
            return (
              <div
                key={d.clave}
                role="listitem"
                className={clases}
                style={{ gridColumn: i + 1, gridRow: 2 }}
              >
                {primero ? (
                  <Link
                    href={`/events/${primero.id}`}
                    className={s.diaEnlace}
                    aria-label={etiqueta}
                    title={d.eventos.map((e) => e.titulo).join(' · ')}
                  >
                    {contenido}
                  </Link>
                ) : (
                  <span className={s.diaEnlace} aria-label={etiqueta}>
                    {contenido}
                  </span>
                )}
              </div>
            );
          })}
          {tira.dias.map((d, i) =>
            d.mes ? (
              <span
                key={`m-${d.clave}`}
                className={s.mes}
                style={{ gridColumn: i + 1, gridRow: 1 }}
              >
                {d.mes}
              </span>
            ) : null
          )}
          <span className={s.mes} style={{ gridColumn: 29, gridRow: 1 }}>
            DESPUÉS
          </span>
          <div role="listitem" className={s.despues} style={{ gridColumn: 29, gridRow: 2 }}>
            {tira.despues ? (
              <>
                <b>+{cuenta(tira.despues.cantidad)}</b>
                <small>hasta {tira.despues.hasta}</small>
              </>
            ) : (
              <small>Nada más programado</small>
            )}
          </div>
        </div>
      </div>
    </V4Card>
  );
}
