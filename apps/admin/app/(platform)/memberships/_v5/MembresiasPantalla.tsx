'use client';

import { Suspense, useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import {
  V4Button,
  V4Icon,
  V4Meter,
  V4Segmented,
  V4SrOnly,
  V4State,
  V4Tag,
  type V4Tone,
} from '@boletera/ui';
import { HttpError } from '@/lib/http';
import {
  useCreateMembershipPlan,
  useMembershipBenefitUsage,
  useMembershipBenefits,
  useMembershipMetrics,
  useMembershipPlans,
  useMembershipRenewals,
  useMembershipRetention,
  useRenewMembership,
  type CreateMembershipPlanInput,
} from '@/lib/queries/memberships';
import { useSession as useAppSession } from '@/lib/use-session';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { fechaCortaMx } from '../../_listas/fechas';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla } from '../../_listas/Pantalla';
import { Aviso, Cifra, Cifras, Dialogo, Tarjeta, irAlListado, panel } from '../../_listas/Panel';
import {
  formatCount,
  formatMoney,
  formatMoneyPrecise,
  formatRatio,
  normalizeRate,
  toCents,
} from '../_lib/money';
import {
  SORT_OPTIONS,
  STATUS_FILTER_OPTIONS,
  adoptionByTier,
  adoptionRate,
  billingLabel,
  buildMembershipAlerts,
  computeMembershipKpis,
  filterAndSortPlans,
  planPriceCents,
  planRevenueCents,
  planStatusMeta,
  renewalStatusMeta,
  retentionSeries,
  slugify,
  statusOf,
  usageByBenefit,
  type AlertTarget,
  type SortKey,
  type StatusFilter,
} from '../_lib/plans';
import { isMembershipsUnavailable } from '../_lib/status';
import { useMembershipsUrlState } from '../_lib/use-memberships-url-state';
import s from './membresias.module.scss';

type Periodo = 'MONTHLY' | 'ANNUAL' | 'SEASON';

const PERIODOS: { value: Periodo; label: string }[] = [
  { value: 'ANNUAL', label: 'Anual' },
  { value: 'MONTHLY', label: 'Mensual' },
  { value: 'SEASON', label: 'Temporada' },
];

type Formulario = {
  nombre: string;
  clave: string;
  nivel: string;
  precio: string;
  periodo: Periodo;
  cupo: string;
  descripcion: string;
  claveEditada: boolean;
};

const formularioVacio = (): Formulario => ({
  nombre: '',
  clave: '',
  nivel: '',
  precio: '',
  periodo: 'ANNUAL',
  cupo: '',
  descripcion: '',
  claveEditada: false,
});

function textoError(causa: unknown): string {
  if (causa instanceof HttpError) return causa.message;
  if (causa instanceof Error) return causa.message;
  return 'Sin respuesta. Revisa la conexión.';
}

const TONO: Record<string, V4Tone> = {
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
  info: 'info',
  neutral: 'neutral',
};
const tonoDe = (t: string): V4Tone => TONO[t] ?? 'neutral';

/** Lo que va dentro de un bloque mientras carga, falla o viene vacío; `null` si hay datos que pintar. */
function EstadoBloque({
  pendiente,
  error,
  vacio,
  textoVacio,
  onReintentar,
}: {
  pendiente: boolean;
  error: unknown;
  vacio: boolean;
  textoVacio: string;
  onReintentar: () => void;
}): ReactNode {
  if (error) {
    return (
      <V4State
        kind="error"
        title={
          isMembershipsUnavailable(error)
            ? 'Este dato todavía no está disponible'
            : 'No pudimos cargarlo'
        }
        action={
          <V4Button variant="secondary" onClick={onReintentar}>
            Reintentar
          </V4Button>
        }
      >
        {textoError(error)}
      </V4State>
    );
  }
  if (pendiente) return <div className={panel.esqueleto} aria-busy="true" aria-label="Cargando" />;
  if (vacio) return <p className={s.vacio}>{textoVacio}</p>;
  return null;
}

export function MembresiasPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  const { can } = useAppSession();
  const orgId = sesion.status === 'ready' ? sesion.orgId : null;
  // Los mismos roles que la API para leer; escribir (crear plan, renovar) pide el permiso de membresías.
  const permiso =
    sesion.role === 'ADMIN' ||
    sesion.role === 'SUPER_ADMIN' ||
    sesion.role === 'VENUE_MANAGER' ||
    sesion.role === 'PROMOTER';
  const puedeEscribir = can('memberships.manage');
  const url = useMembershipsUrlState();
  const q = useDeferredValue(url.q);

  const planes = useMembershipPlans(orgId);
  const metricas = useMembershipMetrics(orgId);
  const beneficios = useMembershipBenefits(orgId);
  const usoQuery = useMembershipBenefitUsage(orgId);
  const renovaciones = useMembershipRenewals(orgId);
  const retencionQuery = useMembershipRetention(orgId);
  const crearPlan = useCreateMembershipPlan(orgId ?? '');
  const renovar = useRenewMembership(orgId ?? '');

  const [dialogo, setDialogo] = useState(false);
  const [form, setForm] = useState<Formulario>(formularioVacio);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [renovando, setRenovando] = useState<string | null>(null);

  const listaPlanes = useMemo(() => planes.data ?? [], [planes.data]);
  const listaRenovaciones = useMemo(() => renovaciones.data ?? [], [renovaciones.data]);
  const listaBeneficios = useMemo(() => beneficios.data ?? [], [beneficios.data]);
  const kpis = useMemo(
    () => computeMembershipKpis(listaPlanes, metricas.data),
    [metricas.data, listaPlanes]
  );
  const alertas = useMemo(
    () => buildMembershipAlerts(listaPlanes, listaRenovaciones, listaBeneficios),
    [listaBeneficios, listaPlanes, listaRenovaciones]
  );
  const niveles = useMemo(() => adoptionByTier(listaPlanes), [listaPlanes]);
  const totalMiembros = niveles.reduce((suma, n) => suma + n.members, 0);
  const uso = useMemo(() => (usoQuery.data ? usageByBenefit(usoQuery.data) : []), [usoQuery.data]);
  const maximoUso = Math.max(1, ...uso.map((u) => u.value));
  const retencion = useMemo(
    () => (retencionQuery.data ? retentionSeries(retencionQuery.data) : []),
    [retencionQuery.data]
  );
  const filtrados = useMemo(
    () => filterAndSortPlans(listaPlanes, { query: q, status: url.status, sort: url.sort }),
    [q, listaPlanes, url.sort, url.status]
  );

  function verPlanes() {
    setAviso(null);
    url.setTab('tiers');
    requestAnimationFrame(() => irAlListado('lista-planes'));
  }

  function irA(destino: AlertTarget) {
    setAviso(null);
    if (destino === 'renewals') {
      url.setTab('renewals');
      return;
    }
    url.setTab('tiers');
    if (destino === 'full' || destino === 'inactive') {
      url.setStatus(destino);
      return;
    }
    // Beneficios: el bloque está más abajo en la misma pestaña.
    requestAnimationFrame(() =>
      document
        .getElementById('beneficios-canjeados')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
  }

  async function enviarPlan() {
    if (crearPlan.isPending) return;
    const nombre = form.nombre.trim();
    const precio = Number(form.precio);
    const cupo = form.cupo.trim() ? Number(form.cupo) : undefined;
    if (!nombre) return setErrorForm('Ponle un nombre al plan.');
    if (!Number.isFinite(precio) || precio <= 0)
      return setErrorForm('El precio debe ser mayor a 0.');
    if (cupo !== undefined && (!Number.isInteger(cupo) || cupo < 1)) {
      return setErrorForm('El cupo máximo debe ser un número entero de 1 en adelante.');
    }
    const cuerpo: CreateMembershipPlanInput = {
      name: nombre,
      slug: form.clave.trim() || slugify(nombre),
      tier: form.nivel.trim() || 'Estándar',
      price: precio,
      billingPeriod: form.periodo,
      description: form.descripcion.trim() || undefined,
      maxMembers: cupo,
    };
    setErrorForm(null);
    try {
      await crearPlan.mutateAsync(cuerpo);
      setAviso(`Plan «${nombre}» creado.`);
      setForm(formularioVacio());
      setDialogo(false);
    } catch (causa) {
      setErrorForm(textoError(causa));
    }
  }

  async function renovarMembresia(membershipId: string) {
    setRenovando(membershipId);
    setErrorAccion(null);
    setAviso(null);
    try {
      await renovar.mutateAsync(membershipId);
      setAviso('Renovación registrada.');
    } catch (causa) {
      setErrorAccion(textoError(causa));
    } finally {
      setRenovando(null);
    }
  }

  const sinMetricas = Boolean(metricas.error);
  const sinPlanes = Boolean(planes.error) && isMembershipsUnavailable(planes.error);
  const cifrasCargando = planes.isPending || metricas.isPending;

  return (
    <Pantalla
      etiqueta="Membresías"
      titulo="Membresías"
      sesion={sesion}
      permiso={permiso}
      error={planes.error}
      cargando={planes.isPending && !planes.data}
      onReintentar={() => void planes.refetch()}
    >
      <div className={panel.pila}>
        <ListaCabecera
          titulo="Membresías"
          accion={
            puedeEscribir ? (
              <V4Button
                variant="primary"
                onClick={() => {
                  setAviso(null);
                  setDialogo(true);
                }}
              >
                <V4Icon name="plus" size={18} />
                Nuevo plan
              </V4Button>
            ) : undefined
          }
        />

        <Cifras columnas={4} etiqueta="Cifras de membresías">
          <Cifra
            etiqueta="Miembros activos"
            valor={cifrasCargando ? '…' : formatCount(kpis.activeMembers)}
            nota={
              sinMetricas
                ? 'Métricas no disponibles'
                : `${formatCount(kpis.activePlans)} ${kpis.activePlans === 1 ? 'plan activo' : 'planes activos'}`
            }
            onAbrir={verPlanes}
          />
          <Cifra
            etiqueta="Beneficios canjeados"
            valor={metricas.isPending ? '…' : formatCount(kpis.benefitsRedeemed)}
            onAbrir={() => irA('benefits')}
          />
          <Cifra
            etiqueta="Tasa de renovación"
            valor={cifrasCargando ? '…' : formatRatio(kpis.renewalRate)}
            onAbrir={() => irA('renewals')}
          />
          <Cifra
            etiqueta="Ingresos"
            valor={cifrasCargando ? '…' : formatMoney(kpis.revenueCents)}
            nota={
              kpis.retention12m != null
                ? `Retención a 12 meses ${formatRatio(kpis.retention12m)}`
                : `${formatCount(kpis.planCount)} ${kpis.planCount === 1 ? 'plan' : 'planes'} en el catálogo`
            }
            onAbrir={verPlanes}
          />
        </Cifras>

        {aviso ? <Aviso tono="ok">{aviso}</Aviso> : null}
        {errorAccion ? <Aviso tono="malo">{errorAccion}</Aviso> : null}

        {alertas.length > 0 && !sinPlanes ? (
          <Tarjeta titulo="Atención" plana>
            <ul className={s.atencion}>
              {alertas.map((a) => (
                <li key={a.id}>
                  <span className={s.punto} data-tono={a.tone} aria-hidden="true" />
                  <span className={a.tone === 'danger' ? s.textoFuerte : undefined}>{a.text}</span>
                  <button type="button" className={panel.accionTexto} onClick={() => irA(a.target)}>
                    {a.action}
                  </button>
                </li>
              ))}
            </ul>
          </Tarjeta>
        ) : null}

        <div className={s.pestanas}>
          <V4Segmented
            label="Vista de membresías"
            value={url.tab}
            options={[
              { value: 'tiers', label: 'Planes y adopción' },
              { value: 'renewals', label: 'Renovación y retención' },
            ]}
            onChange={(v) => url.setTab(v as 'tiers' | 'renewals')}
          />
        </div>

        {url.tab === 'renewals' ? (
          <>
            <Tarjeta titulo="Renovaciones" plana>
              {EstadoBloque({
                pendiente: renovaciones.isPending,
                error: renovaciones.error,
                vacio: listaRenovaciones.length === 0,
                textoVacio: 'No hay membresías en ventana de renovación.',
                onReintentar: () => void renovaciones.refetch(),
              }) ?? (
                <table className={panel.tabla}>
                  <thead>
                    <tr>
                      <th scope="col">Miembro</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Vence</th>
                      <th scope="col">Estado</th>
                      <th scope="col" className={panel.num}>
                        Importe
                      </th>
                      <th scope="col">
                        <V4SrOnly>Acción</V4SrOnly>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaRenovaciones.slice(0, 20).map((r) => {
                      const meta = renewalStatusMeta(r.status);
                      const pendienteDeRenovar = ['DUE', 'OVERDUE'].includes(
                        r.status.toUpperCase()
                      );
                      return (
                        <tr key={r.id}>
                          <td className={`${panel.fuerte} ${s.celdaMiembro}`}>{r.memberName}</td>
                          <td data-etiqueta="Plan">{r.planName}</td>
                          <td data-etiqueta="Vence">{fechaCortaMx(r.expiresAt)}</td>
                          <td className={s.celdaEstado}>
                            <V4Tag tone={tonoDe(meta.tone)}>{meta.label}</V4Tag>
                          </td>
                          <td className={`${panel.num} ${panel.fuerte}`}>
                            {r.amount != null ? formatMoneyPrecise(toCents(r.amount)) : '—'}
                          </td>
                          <td className={s.celdaAccion}>
                            {puedeEscribir && pendienteDeRenovar ? (
                              <V4Button
                                variant="secondary"
                                disabled={renovando === r.membershipId}
                                onClick={() => void renovarMembresia(r.membershipId)}
                              >
                                {renovando === r.membershipId ? 'Renovando' : 'Renovar'}
                              </V4Button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Tarjeta>
            <Tarjeta titulo="Retención">
              {EstadoBloque({
                pendiente: retencionQuery.isPending,
                error: retencionQuery.error,
                vacio: retencion.length === 0,
                textoVacio: 'Todavía no hay serie de retención.',
                onReintentar: () => void retencionQuery.refetch(),
              }) ?? (
                <ul className={s.barras}>
                  {retencion.map((p) => (
                    <li key={p.label}>
                      <span className={s.barraNombre}>{p.label}</span>
                      <V4Meter
                        value={p.value}
                        label={`${p.label}: ${p.value} %`}
                        className={s.medidor}
                      />
                      <span className={s.barraValor}>{p.value} %</span>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          </>
        ) : (
          <>
            <Tarjeta
              id="lista-planes"
              titulo="Planes"
              nota={
                listaPlanes.length > 0
                  ? `${formatCount(filtrados.length)} de ${formatCount(listaPlanes.length)}`
                  : undefined
              }
              plana
            >
              {listaPlanes.length > 0 ? (
                <div className={s.herramientas}>
                  <label className={`${panel.campo} ${s.buscar}`}>
                    <span>Buscar</span>
                    <input
                      type="search"
                      value={url.q}
                      placeholder="Nombre, clave o nivel"
                      onChange={(e) => url.setSearch(e.target.value)}
                    />
                  </label>
                  <label className={`${panel.campo} ${s.orden}`}>
                    <span>Orden</span>
                    <select
                      value={url.sort}
                      onChange={(e) => url.setSort(e.target.value as SortKey)}
                    >
                      {SORT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <V4Segmented
                    label="Estado del plan"
                    value={url.status}
                    options={STATUS_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    onChange={(v) => url.setStatus(v as StatusFilter)}
                  />
                </div>
              ) : null}

              {planes.isPending ? (
                <div className={panel.esqueleto} aria-busy="true" aria-label="Cargando planes" />
              ) : listaPlanes.length === 0 ? (
                <V4State
                  icon="identification-badge"
                  title="Todavía no hay planes"
                  action={
                    puedeEscribir ? (
                      <V4Button variant="primary" onClick={() => setDialogo(true)}>
                        Crear el primero
                      </V4Button>
                    ) : undefined
                  }
                >
                  Crea un plan para medir cuántos miembros se suman y cuántos renuevan.
                </V4State>
              ) : filtrados.length === 0 ? (
                <V4State
                  icon="magnifying-glass"
                  title="Ningún plan con ese criterio"
                  action={
                    <V4Button variant="secondary" onClick={url.clearFilters}>
                      Limpiar filtros
                    </V4Button>
                  }
                >
                  Prueba con otra búsqueda o estado.
                </V4State>
              ) : (
                <table className={panel.tabla}>
                  <thead>
                    <tr>
                      <th scope="col">Plan</th>
                      <th scope="col">Estado</th>
                      <th scope="col" className={panel.num}>
                        Precio
                      </th>
                      <th scope="col">Miembros</th>
                      <th scope="col" className={panel.num}>
                        Renovación
                      </th>
                      <th scope="col" className={panel.num}>
                        Ingresos
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtrados.map((plan) => {
                      const estado = statusOf(plan);
                      const meta = planStatusMeta(estado);
                      const beneficiosN = plan.benefitCount ?? 0;
                      const conCupo = plan.maxMembers != null && plan.maxMembers > 0;
                      const avance = Math.round(adoptionRate(plan) * 100);
                      return (
                        <tr key={plan.id}>
                          <td className={s.celdaPlan}>
                            <div className={s.nombre}>
                              <strong>{plan.name}</strong>
                              <span>
                                {plan.tier} · {formatCount(beneficiosN)}{' '}
                                {beneficiosN === 1 ? 'beneficio' : 'beneficios'}
                              </span>
                            </div>
                          </td>
                          <td className={s.celdaEstado}>
                            <V4Tag tone={tonoDe(meta.tone)}>{meta.label}</V4Tag>
                          </td>
                          <td className={`${panel.num} ${s.celdaPrecio}`} data-etiqueta="Precio">
                            <span className={panel.fuerte}>
                              {formatMoneyPrecise(planPriceCents(plan))}
                            </span>{' '}
                            <span className={panel.suave}>
                              {billingLabel(plan.billingPeriod).toLowerCase()}
                            </span>
                          </td>
                          <td data-etiqueta="Miembros" className={s.celdaMiembros}>
                            <div className={s.miembros}>
                              <span>
                                <strong>{formatCount(plan.memberCount)}</strong>
                                {conCupo ? (
                                  <span className={panel.suave}>
                                    /{formatCount(plan.maxMembers ?? 0)} · {avance} %
                                  </span>
                                ) : (
                                  <span className={panel.suave}>
                                    {' '}
                                    {plan.memberCount === 1 ? 'miembro' : 'miembros'}
                                  </span>
                                )}
                              </span>
                              {conCupo ? (
                                <V4Meter
                                  value={avance}
                                  tone={estado === 'full' ? 'gold' : 'ink'}
                                  label={`${plan.memberCount} de ${plan.maxMembers} miembros`}
                                />
                              ) : null}
                            </div>
                          </td>
                          <td className={panel.num} data-etiqueta="Renovación">
                            {formatRatio(normalizeRate(plan.renewalRate))}
                          </td>
                          <td className={`${panel.num} ${panel.fuerte}`} data-etiqueta="Ingresos">
                            {formatMoney(planRevenueCents(plan))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Tarjeta>

            <div className={panel.par}>
              <Tarjeta titulo="Miembros por nivel">
                {EstadoBloque({
                  pendiente: planes.isPending,
                  error: null,
                  vacio: niveles.length === 0,
                  textoVacio: 'Aparecen cuando publiques planes.',
                  onReintentar: () => void planes.refetch(),
                }) ?? (
                  <ul className={s.barras}>
                    {niveles.map((n) => {
                      const parte =
                        totalMiembros > 0 ? Math.round((n.members / totalMiembros) * 100) : 0;
                      return (
                        <li key={n.tier}>
                          <span className={s.barraNombre}>
                            <strong>{n.tier}</strong>
                            <span>{parte} % de los miembros</span>
                          </span>
                          <V4Meter
                            value={parte}
                            label={`${n.tier}: ${parte} % de los miembros`}
                            className={s.medidor}
                          />
                          <span className={s.barraValor}>{formatCount(n.members)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Tarjeta>
              <Tarjeta id="beneficios-canjeados" titulo="Beneficios canjeados">
                {EstadoBloque({
                  pendiente: usoQuery.isPending,
                  error: usoQuery.error,
                  vacio: uso.length === 0,
                  textoVacio: 'Todavía no hay canjes registrados.',
                  onReintentar: () => void usoQuery.refetch(),
                }) ?? (
                  <ul className={s.barras}>
                    {uso.map((u) => (
                      <li key={u.label}>
                        <span className={s.barraNombre}>
                          <strong>{u.label}</strong>
                        </span>
                        <V4Meter
                          value={Math.round((u.value / maximoUso) * 100)}
                          label={`${u.label}: ${u.value} canjes`}
                          className={s.medidor}
                        />
                        <span className={s.barraValor}>{formatCount(u.value)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Tarjeta>
            </div>
          </>
        )}
      </div>

      <Dialogo
        abierto={dialogo}
        ocupado={crearPlan.isPending}
        onCerrar={() => {
          setDialogo(false);
          setErrorForm(null);
        }}
        titulo="Nuevo plan"
        descripcion="Los miembros lo verán en la tienda en cuanto lo guardes."
        pie={
          <>
            <V4Button
              variant="ghost"
              disabled={crearPlan.isPending}
              onClick={() => setDialogo(false)}
            >
              Cancelar
            </V4Button>
            <V4Button
              variant="primary"
              disabled={crearPlan.isPending}
              onClick={() => void enviarPlan()}
            >
              {crearPlan.isPending ? 'Creando' : 'Crear plan'}
            </V4Button>
          </>
        }
      >
        <form
          className={s.formulario}
          onSubmit={(e) => {
            e.preventDefault();
            void enviarPlan();
          }}
        >
          <label className={panel.campo}>
            <span>Nombre</span>
            <input
              value={form.nombre}
              autoComplete="off"
              onChange={(e) => {
                const nombre = e.target.value;
                setForm((f) => ({
                  ...f,
                  nombre,
                  clave: f.claveEditada ? f.clave : slugify(nombre),
                }));
              }}
            />
          </label>
          <div className={panel.dosCampos}>
            <label className={panel.campo}>
              <span>Clave</span>
              <input
                value={form.clave}
                autoComplete="off"
                onChange={(e) =>
                  setForm((f) => ({ ...f, clave: e.target.value, claveEditada: true }))
                }
              />
              <small>Única en la organización.</small>
            </label>
            <label className={panel.campo}>
              <span>Nivel</span>
              <input
                value={form.nivel}
                placeholder="Ej. Esencial, Plus"
                autoComplete="off"
                onChange={(e) => setForm((f) => ({ ...f, nivel: e.target.value }))}
              />
            </label>
          </div>
          <div className={panel.campo}>
            <span>Periodo</span>
            <V4Segmented
              label="Periodo"
              value={form.periodo}
              options={PERIODOS}
              onChange={(v) => setForm((f) => ({ ...f, periodo: v as Periodo }))}
            />
          </div>
          <div className={panel.dosCampos}>
            <label className={panel.campo}>
              <span>Precio (MXN)</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={form.precio}
                onChange={(e) => setForm((f) => ({ ...f, precio: e.target.value }))}
              />
            </label>
            <label className={panel.campo}>
              <span>Cupo máximo</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                value={form.cupo}
                placeholder="Sin tope"
                onChange={(e) => setForm((f) => ({ ...f, cupo: e.target.value }))}
              />
              <small>Opcional.</small>
            </label>
          </div>
          <label className={panel.campo}>
            <span>Descripción</span>
            <input
              value={form.descripcion}
              autoComplete="off"
              onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))}
            />
            <small>Opcional.</small>
          </label>
          {errorForm ? <Aviso tono="malo">{errorForm}</Aviso> : null}
        </form>
      </Dialogo>
    </Pantalla>
  );
}
