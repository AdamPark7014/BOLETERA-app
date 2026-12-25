'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { V4Skeleton } from '@boletera/ui';
import { http } from '@/lib/http';
import { hasCapability } from '@/lib/permissions';
import { useZReports, type ZReport } from '@/lib/queries/reports';
import { TAQUILLA_URL } from '@/lib/web-url';
import { AnonymousView, useSession } from '../events/_shared/api-state';
import { IconoModulo } from '../_v5/IconoModulo';
import { entero, fechaHora } from '../_v5/numeros';
import { dinero } from '../events/_v5/util';
import s from './taquilla.module.scss';

type AjustesPos = {
  cashVariancePinThreshold: number;
  eventsLookbackHours: number;
  blindCount: boolean;
};

/** Solo administración de la organización cambia el corte ciego (el API responde 403 a los demás). */
const CAMBIA_CIEGO = new Set(['ADMIN', 'SUPER_ADMIN']);

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function leerCorte(z: ZReport) {
  const r = (z.report && typeof z.report === 'object' ? z.report : {}) as Record<string, unknown>;
  return {
    ventas: num(r.totalRevenue),
    operaciones: num(r.totalTransactions),
    esperado: num(r.expectedCash),
    contado: num(r.closingCashCounted),
    diferencia: num(r.variance),
  };
}

/** Módulo Taquilla del panel (maqueta 24-12): abrir la taquilla, los cortes de caja y las reglas del corte. */
export function TaquillaV5() {
  const session = useSession();
  if (session.status === 'anonymous') return <AnonymousView />;
  const role = session.role;
  const orgId = session.orgId;
  // La cajera vende en su app; aquí no ve los cortes de las demás cajas.
  const veCortes = hasCapability(role, 'reports.view') || role === 'TAQUILLA_SUPERVISOR';
  return (
    <div className={s.pila}>
      <header className={s.cabecera}>
        <div>
          <h1 className={s.h1}>Taquilla</h1>
          <p className={s.sub}>Cortes de caja y reglas para cerrar turno.</p>
        </div>
        <a className={s.btnPrim} href={`${TAQUILLA_URL}/venta`} target="_blank" rel="noreferrer">
          <IconoModulo id="vender" size={22} />
          Abrir taquilla
        </a>
      </header>
      <div className={s.rej}>
        {veCortes ? <Cortes orgId={orgId} /> : null}
        <Reglas puedeCambiar={CAMBIA_CIEGO.has(role ?? '')} listo={Boolean(session.token)} />
      </div>
    </div>
  );
}

function Cortes({ orgId }: { orgId: string | null }) {
  const q = useZReports(orgId);
  const filas = (q.data ?? []).slice(0, 12);
  return (
    <section className={s.tarjeta} aria-labelledby="cortes-t">
      <header className={s.cab}>
        <div>
          <h2 id="cortes-t">Cortes de caja</h2>
          <p className={s.nota}>Los últimos turnos cerrados, del más reciente al más viejo.</p>
        </div>
      </header>
      {q.isPending ? (
        <V4Skeleton height={220} radius={12} />
      ) : q.error ? (
        <p className={s.vacio} role="alert">
          No se pudieron leer los cortes. Intenta de nuevo en un momento.
        </p>
      ) : filas.length === 0 ? (
        <p className={s.vacio}>
          Todavía no hay cortes. Aparecen aquí cuando una caja cierra turno.
        </p>
      ) : (
        <ul className={s.lista}>
          {filas.map((z) => {
            const c = leerCorte(z);
            const dif = c.diferencia ?? 0;
            const tono = c.diferencia == null ? 'neutral' : Math.abs(dif) < 0.005 ? 'ok' : 'bad';
            return (
              <li key={z.sessionId} className={s.fila}>
                <div className={s.tx}>
                  <b>{z.terminalName ?? 'Caja'}</b>
                  <span>
                    {fechaHora(z.endedAt ?? null)}
                    {c.operaciones != null
                      ? ` · ${entero(c.operaciones)} ${c.operaciones === 1 ? 'venta' : 'ventas'}`
                      : ''}
                  </span>
                </div>
                <div className={s.cifra}>
                  <span>Vendido</span>
                  <b>{dinero(c.ventas)}</b>
                </div>
                <div className={s.cifra}>
                  <span>Efectivo esperado · contado</span>
                  <b>
                    {dinero(c.esperado)} · {dinero(c.contado)}
                  </b>
                </div>
                <span className={s.chip} data-tono={tono}>
                  {c.diferencia == null
                    ? 'Sin conteo'
                    : tono === 'ok'
                      ? 'Cuadró'
                      : `${dif > 0 ? 'Sobran' : 'Faltan'} ${dinero(Math.abs(dif))}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Reglas({ puedeCambiar, listo }: { puedeCambiar: boolean; listo: boolean }) {
  const qc = useQueryClient();
  const clave = ['taquilla', 'ajustes'];
  const q = useQuery({
    queryKey: clave,
    queryFn: ({ signal }) => http<AjustesPos>('/taquilla/settings', { signal }),
    enabled: listo,
  });
  const cambiar = useMutation({
    mutationFn: (posBlindCount: boolean) =>
      http<AjustesPos>('/taquilla/settings', { method: 'POST', body: { posBlindCount } }),
    onSuccess: (data) => qc.setQueryData(clave, data),
  });
  const ciego = q.data?.blindCount ?? false;
  return (
    <section className={s.tarjeta} aria-labelledby="reglas-t">
      <header className={s.cab}>
        <div>
          <h2 id="reglas-t">Reglas del corte</h2>
          <p className={s.nota}>Valen para todas las cajas de la organización.</p>
        </div>
      </header>
      {q.isPending ? (
        <V4Skeleton height={160} radius={12} />
      ) : q.error ? (
        <p className={s.vacio} role="alert">
          No se pudieron leer las reglas. Intenta de nuevo en un momento.
        </p>
      ) : (
        <ul className={s.reglas}>
          <li className={s.regla}>
            <div className={s.tx}>
              <b id="ciego-t">Corte ciego</b>
              <span>
                La caja cuenta el efectivo sin ver cuánto debería haber.
                {puedeCambiar ? '' : ' Solo un administrador lo cambia.'}
              </span>
              {cambiar.error ? (
                <span className={s.error} role="alert">
                  No se guardó el cambio. Intenta de nuevo.
                </span>
              ) : null}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ciego}
              aria-labelledby="ciego-t"
              className={s.switch}
              disabled={!puedeCambiar || cambiar.isPending}
              onClick={() => cambiar.mutate(!ciego)}
            >
              <i aria-hidden="true" />
            </button>
          </li>
          <li className={s.regla}>
            <div className={s.tx}>
              <b>Diferencia que pide PIN de gerente</b>
              <span>Si el conteo no cuadra por más de esto, cerrar el turno pide PIN.</span>
            </div>
            <b className={s.valor}>{dinero(q.data?.cashVariancePinThreshold ?? null)}</b>
          </li>
          <li className={s.regla}>
            <div className={s.tx}>
              <b>Venta después de empezar</b>
              <span>Horas que una función sigue a la venta en taquilla después de su hora.</span>
            </div>
            <b className={s.valor}>{entero(q.data?.eventsLookbackHours ?? null)} h</b>
          </li>
        </ul>
      )}
    </section>
  );
}
