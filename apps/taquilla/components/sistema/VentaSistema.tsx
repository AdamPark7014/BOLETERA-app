'use client';

import type { ReactNode } from 'react';
import { matizDelEvento } from '@/components/v5/venta-helpers';
import { CajaMarco } from './CajaMarco';
import { Cobrar } from './Cobrar';
import { CobroTerminal, useTerminal } from './CobroTerminal';
import type { Caja } from './comunes';
import { Funciones } from './Funciones';
import { Hecho } from './Hecho';
import { Lugares } from './Lugares';
import type { ModeloVenta } from './modelo';

/**
 * La venta de la taquilla con el sistema único (detrás de `SISTEMA_UNICO`). Dibuja lo que la venta ya sabe
 * (`modelo.ts`); apartar, cobrar, imprimir y trabajar sin red siguen en `app/venta/page.tsx`.
 */
export function VentaSistema({ m }: { m: ModeloVenta }) {
  // Lo anotado y lo congelado manda sobre la etapa de la venta.
  const t = useTerminal(m);
  const matiz = m.evento && m.etapa !== 'EVENT' ? matizDelEvento(m.evento) : null;
  const enLugares = m.etapa !== 'EVENT' && m.etapa !== 'DONE' && m.etapa !== 'TENDER' && m.evento;

  if (t.pantalla) {
    return (
      <CajaMarco activo="/venta" clase="p-cobrar" matiz={matiz} sinBarra>
        {(caja) => <CobroTerminal t={t} m={m} caja={caja} />}
      </CajaMarco>
    );
  }

  if (enLugares && m.evento) {
    return (
      <Lugares
        key={m.evento.id}
        m={m}
        marco={(clase, cuerpo, pie) => (
          <CajaMarco activo="/venta" clase={clase} matiz={matiz} sinBarra pie={pie}>
            {(caja) => cuerpo({ ...caja, cobros: t })}
          </CajaMarco>
        )}
      />
    );
  }
  const clase =
    m.etapa === 'EVENT' || !m.evento ? 'p-funciones' : m.etapa === 'DONE' ? 'p-hecho' : 'p-cobrar';
  const vista = (base: Caja, abrirMas: () => void): ReactNode => {
    const caja = { ...base, cobros: t };
    if (clase === 'p-funciones') return <Funciones m={m} caja={caja} onMas={abrirMas} />;
    if (clase === 'p-hecho') return <Hecho m={m} caja={caja} />;
    return <Cobrar m={m} caja={caja} />;
  };
  return (
    <CajaMarco activo="/venta" clase={clase} matiz={matiz} sinBarra={clase !== 'p-funciones'}>
      {vista}
    </CajaMarco>
  );
}
