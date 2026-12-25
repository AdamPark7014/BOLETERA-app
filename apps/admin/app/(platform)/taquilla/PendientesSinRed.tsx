'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/lib/http';
import { dinero } from '../events/_v5/util';
import s from './taquilla.module.scss';

/** Los mismos roles que el API deja ver y atender las ventas sin registrar. */
export const DECIDE_PENDIENTES: ReadonlySet<string> = new Set([
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'VENUE_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
]);

/** Letras mínimas de la nota (el API pide las mismas). */
const LETRAS_NOTA = 8;

export type VentaSinRegistrar = {
  clientSaleId: string;
  total: number;
  forma: 'CASH' | 'CARD' | 'MIXED';
  creada: string;
  cliente?: string;
  detalle?: string;
  razon?: string;
  caja: string | null;
  cajero: string | null;
  cerradoEn: string;
  motivoCierre: string;
};

const FORMA = { CASH: 'Efectivo', CARD: 'Tarjeta', MIXED: 'Mixto' } as const;

const FECHA = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Mexico_City',
});
const fecha = (iso: string) => (iso ? FECHA.format(new Date(iso)).replace('.', '') : '');

/**
 * «Esperan tu decisión»: ventas sin red que una caja cobró y el servidor no tiene, de cortes cerrados con gerente. Salen
 * solas cuando la caja logra subirlas; si no, alguien deja por escrito qué hizo. Sin pendientes no ocupa espacio.
 */
export function PendientesSinRed({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const clave = ['taquilla', 'pendientes', orgId];
  const consulta = orgId ? `?organizationId=${encodeURIComponent(orgId)}` : '';
  const q = useQuery({
    queryKey: clave,
    queryFn: ({ signal }) =>
      http<VentaSinRegistrar[]>(`/taquilla/pendientes${consulta}`, { signal }),
    refetchInterval: 60_000,
  });
  const alAtender = () => {
    void qc.invalidateQueries({ queryKey: clave });
    void qc.invalidateQueries({ queryKey: ['avisos-campana'] });
  };

  if (q.error) {
    return (
      <p className={s.vacio} role="alert">
        No se pudieron leer las ventas sin red. Intenta de nuevo en un momento.
      </p>
    );
  }
  const ventas = q.data ?? [];
  if (!ventas.length) return null;

  return (
    <section id="sin-red" className={s.tarjeta} aria-labelledby="sinred-t">
      <header className={s.cab}>
        <div>
          <h2 id="sinred-t">
            Ventas sin red: esperan tu decisión<span className={s.cuantas}>{ventas.length}</span>
          </h2>
          <p className={s.nota}>
            Se cobraron y el servidor no las tiene. Si la caja logra subirlas, salen solas de aquí.
          </p>
        </div>
      </header>
      <ul className={s.sinRed}>
        {ventas.map((v) => (
          <Venta key={v.clientSaleId} venta={v} orgId={orgId} alAtender={alAtender} />
        ))}
      </ul>
    </section>
  );
}

function Venta({
  venta,
  orgId,
  alAtender,
}: {
  venta: VentaSinRegistrar;
  orgId: string | null;
  alAtender: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [nota, setNota] = useState('');
  const atender = useMutation({
    mutationFn: () =>
      http(`/taquilla/pendientes/${encodeURIComponent(venta.clientSaleId)}/atendida`, {
        method: 'POST',
        body: { organizationId: orgId ?? undefined, nota: nota.trim() },
      }),
    onSuccess: alAtender,
  });
  const lista = nota.trim().length >= LETRAS_NOTA;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (lista && !atender.isPending) atender.mutate();
  };

  return (
    <li>
      <div className={s.tx}>
        <b>
          {dinero(venta.total)} · {venta.cliente ?? 'Sin nombre'}
        </b>
        <span>{[FORMA[venta.forma], venta.detalle].filter(Boolean).join(' · ')}</span>
        {venta.razon ? <span>Por qué no subió: {venta.razon}</span> : null}
        <span>
          {[
            venta.caja ?? 'Caja',
            venta.cajero,
            `vendida ${fecha(venta.creada)}`,
            `corte ${fecha(venta.cerradoEn)}: ${venta.motivoCierre}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {abierta ? (
        <form className={s.atender} onSubmit={enviar}>
          <label htmlFor={`nota-${venta.clientSaleId}`}>Qué hiciste con ella</label>
          <input
            id={`nota-${venta.clientSaleId}`}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Devolví el dinero, la registré aparte…"
            autoFocus
          />
          <div>
            <button type="submit" className={s.btnPrim} disabled={!lista || atender.isPending}>
              Guardar
            </button>
            <button type="button" className={s.btnSec} onClick={() => setAbierta(false)}>
              Cancelar
            </button>
          </div>
          {atender.error ? (
            <span className={s.error} role="alert">
              No se guardó. Intenta de nuevo.
            </span>
          ) : null}
        </form>
      ) : (
        <button type="button" className={s.btnSec} onClick={() => setAbierta(true)}>
          Ya la atendí
        </button>
      )}
    </li>
  );
}
