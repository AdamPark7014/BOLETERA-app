'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Glifo } from '@boletera/ui/src/sistema';
import type { Modulo } from '@boletera/shared';
import { useGlobalSearch } from '../../(platform)/events/_ticket/useGlobalSearch';
import { seccionesDe } from './modulos';

/** Buscador de siempre: pantallas, eventos y órdenes (Ctrl+K o «/»; Enter abre el primero, Esc cierra). */
export function Buscador({
  token,
  role,
  modulos,
  onCerrar,
}: {
  token: string | null;
  role: string | null;
  modulos: ReadonlySet<Modulo>;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [texto, setTexto] = useState('');
  const caja = useRef<HTMLInputElement>(null);
  const datos = useGlobalSearch(texto, true, token, role);

  useEffect(() => caja.current?.focus(), []);

  const pantallas = useMemo(() => {
    const aguja = texto.trim().toLowerCase();
    if (!aguja) return [];
    return seccionesDe(role, modulos)
      .flatMap((g) => g.items.map((item) => ({ ...item, seccion: g.label })))
      .filter(
        (i) => i.label.toLowerCase().includes(aguja) || i.seccion.toLowerCase().includes(aguja)
      )
      .slice(0, 8)
      .map((i) => ({ key: `p-${i.id}`, href: i.href, label: i.label, meta: i.seccion }));
  }, [texto, role, modulos]);
  const hallazgos = [...pantallas, ...datos.events, ...datos.orders];

  const abrir = (href: string) => {
    onCerrar();
    router.push(href);
  };

  return (
    <div className="velo" onClick={onCerrar}>
      <section
        className="card buscador"
        role="dialog"
        aria-modal="true"
        aria-label="Buscar"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="enc">
          <label className="campo">
            <Glifo nombre="magnifying-glass" tam={20} />
            <span className="vh">Buscar un evento, una orden o una pantalla</span>
            <input
              ref={caja}
              value={texto}
              placeholder="Evento, orden o pantalla"
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hallazgos[0]) abrir(hallazgos[0].href);
                if (e.key === 'Escape') onCerrar();
              }}
            />
          </label>
          <button type="button" className="circ" aria-label="Cerrar" onClick={onCerrar}>
            <Glifo nombre="x" peso="bold" tam={16} />
          </button>
        </div>
        {texto.trim() ? (
          <ul>
            {hallazgos.map((h) => (
              <li key={h.key}>
                <button type="button" className="fila" onClick={() => abrir(h.href)}>
                  <span className="tx">
                    <b>{h.label}</b>
                    <span>{h.meta}</span>
                  </span>
                  <span className="ch">
                    <Glifo nombre="caret-right" peso="bold" tam={16} />
                  </span>
                </button>
              </li>
            ))}
            {hallazgos.length === 0 ? (
              <li className="sub">{datos.searching ? 'Buscando…' : 'Sin resultados.'}</li>
            ) : null}
          </ul>
        ) : (
          <p className="sub">Escribe el nombre de un evento, un folio, un correo o una pantalla.</p>
        )}
      </section>
    </div>
  );
}
