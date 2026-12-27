'use client';

import { formatDayLabel, formatTime } from '@boletera/ui';
import { formatCount } from '../events/_ticket/read';
import { agruparPorDia, type Grupo, type Movimiento } from './_lib/agrupar';
import own from './audit.module.scss';

/** Panel nuevo: por día, y lo repetido en un renglón que se abre. */
export function ListaAgrupada({
  movimientos,
  hoy,
}: {
  movimientos: readonly Movimiento[];
  hoy: string;
}) {
  return (
    <div className={own.dias}>
      {agruparPorDia(movimientos).map(({ dia, grupos }) => {
        const texto = formatDayLabel(new Date(`${dia}T12:00:00`));
        return (
          <section key={dia} aria-label={texto}>
            <h2 className={own.diaTitulo}>{dia === hoy ? 'Hoy' : texto}</h2>
            <ul className={own.lista}>
              {grupos.map((g) => (
                <li key={g.clave}>
                  {g.movimientos.length === 1 ? (
                    <div className={own.mov}>
                      <Texto grupo={g} />
                    </div>
                  ) : (
                    <details>
                      <summary className={own.mov}>
                        <Texto grupo={g} />
                      </summary>
                      <ul className={own.detalle}>
                        {g.movimientos.map((m) => (
                          <li key={m.id}>
                            <time dateTime={m.cuando}>{formatTime(m.cuando)}</time>
                            <span>{m.sobre || g.accion}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Texto({ grupo: g }: { grupo: Grupo }) {
  const n = g.movimientos.length;
  const ultimo = formatTime(g.movimientos[0]!.cuando);
  const primero = formatTime(g.movimientos[n - 1]!.cuando);
  const sobre =
    g.sobre.length > 2
      ? `${g.sobre.slice(0, 2).join(', ')} y ${g.sobre.length - 2} más`
      : g.sobre.join(' y ');
  return (
    <>
      <span className={own.movTexto}>
        <b className={g.alerta ? own.mal : undefined}>
          {g.accion}
          {n > 1 ? <span className={own.veces}>{formatCount(n)} veces</span> : null}
        </b>
        {sobre ? <span>{sobre}</span> : null}
        <span>{g.quien}</span>
      </span>
      <time dateTime={g.movimientos[0]!.cuando}>
        {primero === ultimo ? ultimo : `${primero} a ${ultimo}`}
      </time>
    </>
  );
}
