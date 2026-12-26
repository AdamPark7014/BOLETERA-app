'use client';

import Link from 'next/link';
import { Glifo } from '@boletera/ui/src/sistema';
import type { AvisoCampana } from '../../(platform)/events/_ticket/NotificationBell';

/** Avisos de la campana: solo lo que pide una acción, cada uno con su pantalla. */
export function Avisos({
  avisos,
  onCerrar,
}: {
  avisos: readonly AvisoCampana[] | null;
  onCerrar: () => void;
}) {
  return (
    <section className="card avisos" role="dialog" aria-label="Avisos">
      <div className="enc">
        <h2>Avisos</h2>
        <button type="button" className="circ" aria-label="Cerrar avisos" onClick={onCerrar}>
          <Glifo nombre="x" peso="bold" tam={16} />
        </button>
      </div>
      {!avisos ? (
        <p className="sub">Leyendo…</p>
      ) : avisos.length === 0 ? (
        <p className="sub">Nada pide tu atención.</p>
      ) : (
        <ul>
          {avisos.map((a) => (
            <li key={a.key}>
              <Link href={a.href} className="fila" onClick={onCerrar}>
                <span className="tx">
                  <b>{a.label}</b>
                </span>
                <span className={a.tone === 'danger' ? 'pill bad' : 'pill warn'}>{a.count}</span>
                <span className="ch">
                  <Glifo nombre="caret-right" peso="bold" tam={16} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
