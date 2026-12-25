'use client';

import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@/lib/api';
import s from './dia.module.scss';

type Entrada = {
  at: string;
  gate: string | null;
  staff: string | null;
  kind: 'VERIFIED' | 'UNVERIFIED' | 'MANUAL' | 'DUPLICATE';
};

type Boleto = {
  ticketId: string;
  code: string | null;
  buyerName: string | null;
  section: string | null;
  row: string | null;
  seatNumber: string | null;
  entries: Entrada[];
};

const MARCA: Record<Entrada['kind'], string> = {
  VERIFIED: 'Comprobada',
  UNVERIFIED: 'Sin comprobar',
  MANUAL: 'Pasó a mano',
  DUPLICATE: 'Repetida sin señal',
};

function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function lugar(b: Boleto): string {
  return [b.section, b.row && `fila ${b.row}`, b.seatNumber && `asiento ${b.seatNumber}`]
    .filter(Boolean)
    .join(' · ');
}

/** Lo que entró sin comprobar o a mano, con cada entrada de ese boleto. No se pinta si no hay nada que revisar. */
export function RevisionDePuerta({
  funciones,
  token,
}: {
  funciones: { id: string; title: string }[];
  token: string | null;
}) {
  const q = useQuery({
    queryKey: ['puerta-revision', funciones.map((f) => f.id)],
    enabled: Boolean(token) && funciones.length > 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      const listas = await Promise.all(
        funciones.map(async (f) => {
          const r = await adminApi<{ items: Boleto[] }>(
            `/access/events/${encodeURIComponent(f.id)}/review`,
            token as string
          );
          return (r.items ?? []).map((boleto) => ({ funcion: f.title, boleto }));
        })
      );
      return listas.flat();
    },
  });

  if (q.isError) {
    return <p className={s.nota}>No se pudo leer lo que está por revisar en puerta.</p>;
  }
  if (!q.data?.length) return null;

  return (
    <section className={s.tarjeta} aria-labelledby="dia-revision">
      <div className={s.tarjetaCabeza}>
        <h2 className={s.tarjetaTitulo} id="dia-revision">
          Por revisar en puerta
        </h2>
        <span className={s.etiquetaPeriodo}>
          {q.data.length === 1 ? '1 boleto' : `${q.data.length} boletos`}
        </span>
      </div>
      <ul className={s.revision}>
        {q.data.map(({ funcion, boleto }) => (
          <li key={boleto.ticketId} className={s.revisionBoleto}>
            <p className={s.zonaNombre}>
              <b>{[boleto.code, boleto.buyerName].filter(Boolean).join(' · ')}</b>
              <small>{[funcion, lugar(boleto)].filter(Boolean).join(' · ')}</small>
            </p>
            <ul className={s.revisionEntradas}>
              {boleto.entries.map((e) => (
                <li key={`${e.at}-${e.staff}`} data-kind={e.kind}>
                  <b>{hora(e.at)} h</b>
                  <span>{MARCA[e.kind] ?? e.kind}</span>
                  <span>{[e.gate, e.staff].filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
