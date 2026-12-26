'use client';

import { useEffect, useState } from 'react';
import { friendlyError } from '@/lib/errors';
import { loadSeatStatuses, subscribeInventory } from '@/lib/inventory';

/** Solo AVAILABLE se vende; todo lo demás es lugar ocupado desde la ventanilla (igual que `PosSeatMap`). */
export const seVende = (estado: string | undefined) => !estado || estado === 'available';

/**
 * Estado de cada butaca: barrido inicial, deltas por SSE y un barrido cada 30 s. Hasta el primer barrido no se
 * sabe qué está vendido y `listo` es falso: no se deja elegir nada.
 */
export function useEstadosButaca(eventId: string, activo: boolean) {
  const [estados, setEstados] = useState<Record<string, string>>({});
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    setEstados({});
    setListo(false);
    setError(null);
  }, [eventId]);

  useEffect(() => {
    if (!activo || !eventId) return undefined;
    const signal = { cancelled: false };
    const barrer = () => {
      loadSeatStatuses(eventId, signal)
        .then((lista) => {
          if (signal.cancelled) return;
          setEstados(lista);
          setListo(true);
          setError(null);
        })
        .catch((err: unknown) => {
          if (!signal.cancelled) {
            setError(friendlyError(err, 'No se pudo cargar la disponibilidad del plano.'));
          }
        });
    };
    barrer();
    const soltar = subscribeInventory(eventId, {
      onTruncated: barrer,
      onDelta: (delta) => {
        if (signal.cancelled) return;
        setEstados((previo) => {
          const siguiente = { ...previo };
          for (const c of delta.changes) {
            if (c.seatId) siguiente[c.seatId] = c.status.toLowerCase();
          }
          return siguiente;
        });
      },
    });
    const reloj = setInterval(barrer, 30000);
    return () => {
      signal.cancelled = true;
      soltar();
      clearInterval(reloj);
    };
  }, [eventId, activo, intento]);

  return { estados, listo, error, reintentar: () => setIntento((n) => n + 1) };
}
