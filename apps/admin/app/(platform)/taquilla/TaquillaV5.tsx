'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { V4Icon, V4Skeleton } from '@boletera/ui';
import { http } from '@/lib/http';
import { hasCapability } from '@/lib/permissions';
import {
  useCajasAbiertas,
  useZReports,
  type CajaAbierta,
  type ZReport,
} from '@/lib/queries/reports';
import { TAQUILLA_URL } from '@/lib/web-url';
import { AnonymousView, useSession } from '../events/_shared/api-state';
import { IconoModulo } from '../_v5/IconoModulo';
import { entero } from '../_v5/numeros';
import { pesos as dinero } from '../_listas/dinero';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import { CerrarCaja } from './CerrarCaja';
import { DECIDE_PENDIENTES, PendientesSinRed } from './PendientesSinRed';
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

const METODO: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  SPEI: 'Transferencia',
  MIXED: 'Mixto',
  COURTESY: 'Cortesía',
};

function leerCorte(z: ZReport) {
  const r = (z.report && typeof z.report === 'object' ? z.report : {}) as Record<string, unknown>;
  const porMetodo = Object.entries(
    (r.byMethod && typeof r.byMethod === 'object' ? r.byMethod : {}) as Record<string, unknown>
  )
    .map(([k, v]) => [METODO[k] ?? k, num(v) ?? 0] as const)
    .filter(([, v]) => v > 0);
  const retiros = Array.isArray(r.cashDrops)
    ? (r.cashDrops as { amount?: unknown }[]).reduce((a, d) => a + (num(d.amount) ?? 0), 0)
    : null;
  const p = (r.pendientes && typeof r.pendientes === 'object' ? r.pendientes : null) as {
    cuantas?: unknown;
    total?: unknown;
    motivo?: unknown;
    sinLeer?: unknown;
  } | null;
  return {
    // Ventas sin red que no estaban registradas al cerrar (se cerró con PIN de gerente y motivo).
    pendientes: p
      ? {
          cuantas: num(p.cuantas) ?? 0,
          total: num(p.total) ?? 0,
          motivo: typeof p.motivo === 'string' ? p.motivo : '',
          sinLeer: p.sinLeer === true,
        }
      : null,
    ventas: num(r.totalRevenue),
    operaciones: num(r.totalTransactions),
    esperado: num(r.expectedCash),
    contado: num(r.closingCashCounted),
    diferencia: num(r.variance),
    fondo: num(r.openingCash),
    efectivo: num(r.cashSales),
    cortesias: num(r.compCount),
    retiros,
    porMetodo,
  };
}

const HORA = new Intl.DateTimeFormat('es-MX', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Mexico_City',
});
const hora = (iso?: string | null) => (iso ? HORA.format(new Date(iso)) : '—');
const DIA = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Mexico_City',
});
/** «19:07» si fue hoy; «24 dic, 19:07» si no. */
function cuando(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const dia = DIA.format(d).replace('.', '');
  return dia === DIA.format(new Date()).replace('.', '') ? hora(iso) : `${dia}, ${hora(iso)}`;
}

/** Módulo Taquilla del panel (maqueta 24-12): abrir la taquilla, los cortes de caja y las reglas del corte. */
export function TaquillaV5() {
  const session = useSession();
  // Panel nuevo: aquí se administran las cajas; vender es del perfil de taquilla.
  const nuevo = usePanelNuevo();
  if (session.status === 'anonymous') return <AnonymousView />;
  const role = session.role;
  const orgId = session.orgId;
  // La cajera vende en su app; aquí no ve los cortes de las demás cajas.
  const veCortes =
    role === 'TAQUILLA_SUPERVISOR' ||
    role === 'TAQUILLA_ADMIN' ||
    hasCapability(role, 'reports.view');
  return (
    <div className={s.pila}>
      <header className={s.cabecera}>
        <div>
          <h1 className={s.h1}>{nuevo ? 'Cajas' : 'Taquilla'}</h1>
          <p className={s.sub}>Cortes de caja y reglas para cerrar turno.</p>
        </div>
        {nuevo ? null : (
          <a className={s.btnPrim} href={`${TAQUILLA_URL}/venta`} target="_blank" rel="noreferrer">
            <IconoModulo id="vender" size={22} />
            Abrir taquilla
          </a>
        )}
      </header>
      {DECIDE_PENDIENTES.has(role ?? '') && session.token ? (
        <PendientesSinRed orgId={orgId} />
      ) : null}
      {veCortes ? (
        <Abiertas orgId={orgId} cierra={nuevo && DECIDE_PENDIENTES.has(role ?? '')} />
      ) : null}
      <div className={s.rej}>
        {veCortes ? <Cortes orgId={orgId} /> : null}
        <Reglas puedeCambiar={CAMBIA_CIEGO.has(role ?? '')} listo={Boolean(session.token)} />
      </div>
    </div>
  );
}

function Cortes({ orgId }: { orgId: string | null }) {
  const nuevo = usePanelNuevo();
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
        <>
          {/* Encabezado una vez, no en cada renglón (revisor, 25-12). */}
          <div className={`${s.fila} ${s.filaCab}`} aria-hidden="true">
            <span>Caja y cierre</span>
            <span>Vendido</span>
            {nuevo ? (
              <>
                <span>Debía haber</span>
                <span>Se contó</span>
              </>
            ) : (
              <span>Esperado · contado</span>
            )}
            <span className={s.der}>Resultado</span>
          </div>
          <ul className={s.lista}>
            {filas.map((z) => {
              const c = leerCorte(z);
              const dif = c.diferencia ?? 0;
              const tono = c.diferencia == null ? 'neutral' : Math.abs(dif) < 0.005 ? 'ok' : 'bad';
              return (
                <li key={z.sessionId}>
                  {/* Cada corte se abre para ver de dónde sale el esperado (revisor, 25-12). */}
                  <details className={s.corte}>
                    <summary className={s.fila}>
                      <div className={s.tx}>
                        <b>{z.terminalName ?? 'Caja'}</b>
                        <span>
                          {z.cashierName ? `Cerró ${z.cashierName}${nuevo ? '' : ' · '}` : ''}
                          {nuevo ? null : cuando(z.endedAt)}
                        </span>
                        {nuevo ? <span>{cuando(z.endedAt)}</span> : null}
                        {c.pendientes ? (
                          <span>
                            {c.pendientes.sinLeer
                              ? 'Cerrado sin leer sus ventas sin red'
                              : `${c.pendientes.cuantas} ${c.pendientes.cuantas === 1 ? 'venta' : 'ventas'} sin registrar al cerrar`}
                          </span>
                        ) : null}
                      </div>
                      <div className={s.cifra}>
                        <span className={s.etq}>Vendido</span>
                        <b>{dinero(c.ventas)}</b>
                        {c.operaciones != null ? (
                          <span>
                            {entero(c.operaciones)} {c.operaciones === 1 ? 'venta' : 'ventas'}
                          </span>
                        ) : null}
                      </div>
                      {nuevo ? (
                        <>
                          <div className={s.cifra}>
                            <span className={s.etq}>Debía haber</span>
                            <b>{dinero(c.esperado)}</b>
                          </div>
                          <div className={s.cifra}>
                            <span className={s.etq}>Se contó</span>
                            <b>{dinero(c.contado)}</b>
                          </div>
                        </>
                      ) : (
                        <div className={s.cifra}>
                          <span className={s.etq}>Esperado · contado</span>
                          <b>
                            {dinero(c.esperado)} · {dinero(c.contado)}
                          </b>
                        </div>
                      )}
                      <span className={s.fin}>
                        <span className={s.chip} data-tono={tono}>
                          {c.diferencia == null
                            ? 'Sin conteo'
                            : tono === 'ok'
                              ? 'Cuadró'
                              : `${dif > 0 ? 'Sobran' : 'Faltan'} ${dinero(Math.abs(dif))}`}
                        </span>
                        <V4Icon name="caret-down" size={16} className={s.flecha} />
                      </span>
                    </summary>
                    <div className={s.detalle}>
                      <dl className={s.cuenta} aria-label="Cómo se calculó el esperado">
                        <p className={s.subt}>Cuenta del efectivo</p>
                        <div>
                          <dt>Turno</dt>
                          <dd>
                            {cuando(z.startedAt)} a {hora(z.endedAt)}
                          </dd>
                        </div>
                        <div>
                          <dt>Fondo inicial</dt>
                          <dd>{dinero(c.fondo)}</dd>
                        </div>
                        <div>
                          <dt>+ Efectivo vendido</dt>
                          <dd>{dinero(c.efectivo)}</dd>
                        </div>
                        <div>
                          <dt>− Retiros</dt>
                          <dd>{dinero(c.retiros)}</dd>
                        </div>
                        <div className={s.total}>
                          <dt>Esperado en caja</dt>
                          <dd>{dinero(c.esperado)}</dd>
                        </div>
                        <div>
                          <dt>Contado</dt>
                          <dd>{dinero(c.contado)}</dd>
                        </div>
                      </dl>
                      <dl className={s.cuenta} aria-label="Vendido por forma de pago">
                        <p className={s.subt}>Vendido por forma de pago</p>
                        {c.porMetodo.length === 0 ? (
                          <div>
                            <dt>Sin ventas cobradas</dt>
                            <dd>—</dd>
                          </div>
                        ) : (
                          c.porMetodo.map(([m, v]) => (
                            <div key={m}>
                              <dt>{m}</dt>
                              <dd>{dinero(v)}</dd>
                            </div>
                          ))
                        )}
                        {c.cortesias ? (
                          <div>
                            <dt>Cortesías</dt>
                            <dd>{entero(c.cortesias)}</dd>
                          </div>
                        ) : null}
                      </dl>
                      {c.pendientes || z.resueltas || z.registradasDespues ? (
                        <dl className={s.cuenta} aria-label="Ventas sin red del turno">
                          <p className={s.subt}>Ventas sin red</p>
                          {c.pendientes && !c.pendientes.sinLeer ? (
                            <div>
                              <dt>Sin registrar al cerrar ({c.pendientes.cuantas})</dt>
                              <dd>{dinero(c.pendientes.total)}</dd>
                            </div>
                          ) : null}
                          {z.registradasDespues ? (
                            <div>
                              <dt>
                                Subieron después ({z.registradasDespues.cuantas}), en efectivo
                              </dt>
                              <dd>{dinero(z.registradasDespues.efectivo)}</dd>
                            </div>
                          ) : null}
                          {z.resueltas ? (
                            <div>
                              <dt>Devueltas o anuladas ({z.resueltas.cuantas})</dt>
                              <dd>{dinero(z.resueltas.total)}</dd>
                            </div>
                          ) : null}
                          {c.pendientes?.motivo ? (
                            <div>
                              <dt>Motivo del cierre</dt>
                              <dd>{c.pendientes.motivo}</dd>
                            </div>
                          ) : null}
                        </dl>
                      ) : null}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/** Cajas abiertas ahora: quién atiende, desde cuándo y cuánto lleva (revisor, 25-12). */
function Abiertas({ orgId, cierra }: { orgId: string | null; cierra: boolean }) {
  const nuevo = usePanelNuevo();
  const [porCerrar, setPorCerrar] = useState<CajaAbierta | null>(null);
  const q = useCajasAbiertas(orgId);
  const cajas = q.data ?? [];
  return (
    <section className={s.tarjeta} aria-labelledby="abiertas-t">
      <header className={s.cab}>
        <div>
          <h2 id="abiertas-t">
            Cajas abiertas{cajas.length ? <span className={s.cuantas}>{cajas.length}</span> : null}
          </h2>
          <p className={s.nota}>Se actualiza cada minuto.</p>
        </div>
      </header>
      {q.isPending ? (
        <V4Skeleton height={64} radius={12} />
      ) : q.error ? (
        <p className={s.vacio} role="alert">
          No se pudieron leer las cajas abiertas. Intenta de nuevo en un momento.
        </p>
      ) : cajas.length === 0 ? (
        <p className={s.vacio}>Ninguna caja abierta ahora.</p>
      ) : (
        <ul className={s.cajas}>
          {cajas.map((c) => {
            // Un turno de más de 16 h casi siempre es una caja que no se cerró: se marca y se dice.
            const horas = c.startedAt
              ? (Date.now() - new Date(c.startedAt).getTime()) / 3_600_000
              : 0;
            const vieja = horas > 16;
            const repetida = Boolean(
              c.terminalName && cajas.some((o) => o !== c && o.terminalName === c.terminalName)
            );
            return (
              <li key={c.sessionId} className={s.caja} data-vieja={vieja || undefined}>
                <span className={s.punto} aria-hidden="true" />
                <div className={s.tx}>
                  <b>{c.terminalName ?? 'Caja'}</b>
                  {nuevo ? (
                    <>
                      <span>{c.cashierName ?? 'Sin nombre'}</span>
                      <span>Desde {cuando(c.startedAt)}</span>
                    </>
                  ) : (
                    <span>
                      {c.cashierName ?? 'Sin nombre'} · desde {cuando(c.startedAt)}
                    </span>
                  )}
                  {vieja ? (
                    <span className={s.aviso}>
                      Abierta hace{' '}
                      {horas >= 48 ? `${Math.floor(horas / 24)} días` : `${Math.floor(horas)} h`}
                    </span>
                  ) : null}
                  {nuevo && repetida ? (
                    <span className={s.aviso}>{c.terminalName} tiene más de un turno abierto</span>
                  ) : null}
                </div>
                <div className={`${s.cifra} ${s.der}`}>
                  {nuevo ? <span>Vendido en el turno</span> : null}
                  <b>{dinero(c.salesTotal)}</b>
                  <span>
                    {entero(c.salesCount)} {c.salesCount === 1 ? 'venta' : 'ventas'} · fondo{' '}
                    {dinero(c.openingCash)}
                  </span>
                </div>
                {cierra ? (
                  <button
                    type="button"
                    className={`${s.btnSec} ${s.cierra}`}
                    aria-label={`Cerrar caja ${c.terminalName ?? ''}`.trim()}
                    onClick={() => setPorCerrar(c)}
                  >
                    Cerrar caja
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {porCerrar ? (
        <CerrarCaja
          key={porCerrar.sessionId}
          caja={porCerrar}
          desde={cuando(porCerrar.startedAt)}
          orgId={orgId}
          onCerrar={() => setPorCerrar(null)}
        />
      ) : null}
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
