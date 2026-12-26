'use client';

/**
 * «Hoy» y «Más» del sistema único (los dos viven en `/dashboard`; «Más» con `?vista=mas`).
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Cabecera, Estado, Glifo } from '@boletera/ui/src/sistema';
import { useAvisos } from '../../(platform)/events/_ticket/NotificationBell';
import { Armazon, type ContextoPanel } from '../_panel/Armazon';
import { Avisos } from './Capas';
import { Hoy } from './Hoy';
import { Mas } from '../_panel/Mas';
import { seccionesDe } from '../_panel/modulos';
import './hoy.scss';

const FECHA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function HoySistema() {
  const mas = useSearchParams().get('vista') === 'mas';
  return (
    <Armazon activa={mas ? 'mas' : 'hoy'} clase={mas ? 'p-mas' : 'p-hoy'}>
      {(panel) => (mas ? <Mas panel={panel} /> : <Inicio panel={panel} />)}
    </Armazon>
  );
}

function Inicio({ panel }: { panel: ContextoPanel }) {
  const router = useRouter();
  const { token, role, modulos } = panel;
  const conInicio = modulos.has('admin.hoy');
  const [avisando, setAvisando] = useState(false);
  const avisos = useAvisos(token, role);

  // Un rol sin inicio va a la primera pantalla que sí puede abrir, como en el panel de siempre.
  useEffect(() => {
    if (!role || conInicio) return;
    const destino = seccionesDe(role, modulos)[0]?.items[0]?.href;
    if (destino && destino !== '/dashboard') router.replace(destino);
  }, [router, role, modulos, conInicio]);

  useEffect(() => {
    if (!avisando) return undefined;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvisando(false);
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [avisando]);

  const nombrePila = panel.nombre.split(' ')[0];
  return (
    <>
      <Cabecera
        titulo={nombrePila ? `Hola, ${mayuscula(nombrePila)}` : 'Hola'}
        sub={mayuscula(FECHA.format(new Date()))}
        acciones={
          <>
            <button
              type="button"
              className="circ"
              aria-label="Buscar"
              aria-haspopup="dialog"
              onClick={panel.buscar}
            >
              <Glifo nombre="magnifying-glass" tam={20} />
            </button>
            {avisos.enabled ? (
              <button
                type="button"
                className="circ"
                aria-label={
                  avisos.total > 0
                    ? `Avisos: ${avisos.total} piden acción`
                    : 'Avisos: nada pendiente'
                }
                aria-expanded={avisando}
                onClick={() => setAvisando((v) => !v)}
              >
                <Glifo nombre="bell" tam={20} />
                {avisos.total > 0 ? <i className="punto" /> : null}
              </button>
            ) : null}
          </>
        }
      />
      {avisando ? <Avisos avisos={avisos.alerts} onCerrar={() => setAvisando(false)} /> : null}
      {panel.sinRed}
      {!conInicio ? (
        <Estado glifo="lock-simple" titulo="Tu rol no incluye el inicio">
          Abre una sección desde «Más».
        </Estado>
      ) : (
        <Hoy token={token} role={role} modulos={modulos} />
      )}
    </>
  );
}
