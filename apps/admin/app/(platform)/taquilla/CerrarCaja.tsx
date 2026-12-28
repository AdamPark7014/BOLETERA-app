'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { V4Button } from '@boletera/ui';
import { http } from '@/lib/http';
import { queryKeys } from '@/lib/query-keys';
import type { CajaAbierta } from '@/lib/queries/reports';
import { pesos as dinero } from '../_listas/dinero';
import { Aviso, Dialogo } from '../_listas/Panel';
import { MOTIVO_MAX, falloDeCierre, leerConteo, motivoListo } from './cierre';
import s from './taquilla.module.scss';

type Corte = { expectedCash?: number; closingCashCounted?: number; variance?: number };

/** Cerrar una caja que se quedó abierta: quién la tiene, el efectivo contado, el motivo y, si el API lo pide, el PIN. */
export function CerrarCaja({
  caja,
  desde,
  orgId,
  onCerrar,
}: {
  caja: CajaAbierta;
  /** «24 dic, 19:07», como en la lista. */
  desde: string;
  orgId: string | null;
  onCerrar: () => void;
}) {
  const qc = useQueryClient();
  const [conteo, setConteo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [pin, setPin] = useState('');
  const [pidePin, setPidePin] = useState(false);
  const contado = leerConteo(conteo);
  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['taquilla', 'cajas-abiertas'] });
    void qc.invalidateQueries({ queryKey: queryKeys.reports.zReports(orgId ?? '') });
  };
  const cierre = useMutation({
    mutationFn: () =>
      http<Corte>(`/taquilla/sessions/${encodeURIComponent(caja.sessionId)}/close`, {
        method: 'POST',
        body: {
          closingCashCounted: contado,
          motivo: motivo.trim(),
          organizationId: orgId ?? undefined,
          ...(pidePin && pin ? { managerPin: pin } : {}),
        },
      }),
    onSuccess: refrescar,
    onError: (e) => {
      const f = falloDeCierre(e);
      if (f.pidePin) setPidePin(true);
      if (f.recontar) setConteo('');
      setPin('');
      refrescar();
    },
  });
  const fallo = cierre.error ? falloDeCierre(cierre.error) : null;
  const listo = contado !== null && motivoListo(motivo) && (!pidePin || pin.length > 0);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (listo && !cierre.isPending) cierre.mutate();
  };
  const nombre = caja.terminalName ?? 'Caja';

  if (cierre.data) {
    const dif = cierre.data.variance ?? 0;
    return (
      <Dialogo
        abierto
        titulo="Caja cerrada"
        descripcion={`${nombre}. El corte ya está en la lista.`}
        onCerrar={onCerrar}
        pie={
          <V4Button variant="secondary" onClick={onCerrar}>
            Listo
          </V4Button>
        }
      >
        <dl className={s.cuenta}>
          <div>
            <dt>Debía haber</dt>
            <dd>{dinero(cierre.data.expectedCash ?? null)}</dd>
          </div>
          <div>
            <dt>Se contó</dt>
            <dd>{dinero(cierre.data.closingCashCounted ?? contado)}</dd>
          </div>
          <div className={s.total}>
            <dt>{Math.abs(dif) < 0.005 ? 'Cuadró' : dif > 0 ? 'Sobran' : 'Faltan'}</dt>
            <dd>{dinero(Math.abs(dif))}</dd>
          </div>
        </dl>
      </Dialogo>
    );
  }

  return (
    <Dialogo
      abierto
      titulo={`Cerrar ${nombre}`}
      descripcion={`La abrió ${caja.cashierName ?? 'alguien sin nombre'}, ${desde}. Si está vendiendo, su turno se corta al cerrar.`}
      ocupado={cierre.isPending}
      onCerrar={onCerrar}
      pie={
        <>
          <V4Button variant="ghost" disabled={cierre.isPending} onClick={onCerrar}>
            Cancelar
          </V4Button>
          <V4Button
            variant="danger"
            type="submit"
            form="cerrar-caja"
            disabled={!listo || cierre.isPending}
          >
            {cierre.isPending ? 'Cerrando' : 'Cerrar caja'}
          </V4Button>
        </>
      }
    >
      <form id="cerrar-caja" className={s.cerrar} onSubmit={enviar}>
        {fallo ? <Aviso tono={fallo.pidePin ? 'atencion' : 'malo'}>{fallo.texto}</Aviso> : null}
        <label>
          <span>Efectivo contado en el cajón</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={conteo}
            onChange={(e) => setConteo(e.target.value)}
            aria-invalid={conteo !== '' && contado === null}
          />
          <small>Cuenta también el fondo.</small>
        </label>
        <label>
          <span>Por qué la cierras desde aquí</span>
          <input
            value={motivo}
            maxLength={MOTIVO_MAX}
            placeholder="Se fue sin cerrar su turno"
            onChange={(e) => setMotivo(e.target.value)}
          />
          <small>Queda en la bitácora con tu nombre.</small>
        </label>
        {pidePin ? (
          <label>
            <span>PIN de gerente</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoFocus
            />
          </label>
        ) : null}
      </form>
    </Dialogo>
  );
}
