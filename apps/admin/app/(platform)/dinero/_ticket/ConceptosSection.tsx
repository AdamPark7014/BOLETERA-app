'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TicketButton } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { Segment, Switch } from '../../events/_ticket/controls';
import frame from '../../events/_ticket/frame.module.scss';
import styles from './conceptos.module.scss';
import {
  CHANNEL_OPTIONS,
  EVENT_ONLY,
  GROUPS,
  METHOD_OPTIONS,
  draftBody,
  draftFrom,
  isZero,
  money,
  payerText,
  pct,
  valueText,
  type ChargeRulesView,
  type ConceptRow,
  type Draft,
  type Preview,
  type SavedRule,
} from './charges';

type Props = { token: string; role: string | null };

/**
 * Conceptos de cobro: qué se cobra, a quién y de dónde sale cada valor (plataforma, promotor, evento), con un
 * simulador que usa el mismo cálculo del checkout. Escriben ADMIN y SUPER_ADMIN.
 */
export function ConceptosSection({ token, role }: Props) {
  const canEdit = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const [view, setView] = useState<ChargeRulesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [editing, setEditing] = useState<{ row: ConceptRow; draft: Draft } | null>(null);

  useEffect(() => {
    let alive = true;
    adminApi<ChargeRulesView>('/pricing/charge-rules', token)
      .then((v) => alive && setView(v))
      .catch(
        (e: unknown) =>
          alive && setError(e instanceof ApiError ? e.userMessage : 'No se leyeron los conceptos.')
      );
    return () => {
      alive = false;
    };
  }, [token, nonce]);

  const rows = useMemo(() => new Map(view?.concepts.map((c) => [c.concept, c]) ?? []), [view]);

  function open(row: ConceptRow) {
    if (!canEdit || EVENT_ONLY.includes(row.concept)) return;
    setEditing({ row, draft: draftFrom(row.concept, row.effective, null) });
  }

  return (
    <section className={styles.page}>
      <header className={frame.sectionHead}>
        <h1 className={frame.sectionTitle}>Conceptos de cobro</h1>
        <p className={frame.quiet}>Un solo cálculo para catálogo, ficha, pago y taquilla.</p>
      </header>

      {error ? (
        <p className={frame.danger} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.layout}>
        <div className={styles.main}>
          {!view && !error ? <p className={frame.quiet}>Cargando conceptos.</p> : null}
          {view
            ? GROUPS.map((group) => (
                <section key={group.title} className={styles.group} aria-label={group.title}>
                  <h2 className={styles.groupTitle}>{group.title}</h2>
                  <ul className={styles.list}>
                    {group.concepts.map((concept) => {
                      const row = rows.get(concept);
                      if (!row) return null;
                      return (
                        <ConceptItem
                          key={concept}
                          row={row}
                          canEdit={canEdit && !EVENT_ONLY.includes(concept)}
                          onOpen={() => open(row)}
                        />
                      );
                    })}
                  </ul>
                </section>
              ))
            : null}
        </div>

        <aside className={styles.side} aria-label="Simulador">
          <Simulator
            token={token}
            draft={editing ? draftBody(editing.draft, editing.row.effective) : null}
          />
        </aside>
      </div>

      {editing ? (
        <RuleEditor
          key={editing.row.concept}
          token={token}
          role={role}
          row={editing.row}
          draft={editing.draft}
          saved={view?.rules ?? []}
          onDraft={(draft) => setEditing((cur) => (cur ? { ...cur, draft } : cur))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNonce((n) => n + 1);
          }}
        />
      ) : null}
    </section>
  );
}

function ConceptItem({
  row,
  canEdit,
  onOpen,
}: {
  row: ConceptRow;
  canEdit: boolean;
  onOpen: () => void;
}) {
  const rule = row.effective;
  const zero = isZero(rule);
  const eventOnly = EVENT_ONLY.includes(row.concept);
  const taquillaDiffers =
    row.concept === 'SERVICE_FEE' && row.taquilla && valueText(row.taquilla) !== valueText(rule);
  const body = (
    <>
      <span className={styles.itemName}>{row.label}</span>
      <span className={zero ? styles.itemValueZero : styles.itemValue}>
        {eventOnly ? 'Por evento' : valueText(rule)}
      </span>
      <span className={styles.itemMeta}>
        <span>{payerText(rule, row.concept)}</span>
        {rule && rule.vatRate > 0 && !zero ? <span>IVA {pct(rule.vatRate)}</span> : null}
        {taquillaDiffers ? <span>Taquilla: {valueText(row.taquilla)}</span> : null}
      </span>
      <span className={styles.source} data-source={rule?.source ?? ''}>
        {eventOnly ? 'Evento' : (rule?.source ?? 'Plataforma')}
      </span>
    </>
  );
  return (
    <li>
      {canEdit ? (
        <button type="button" className={styles.item} onClick={onOpen}>
          {body}
          <span className={styles.chevron} aria-hidden>
            ›
          </span>
        </button>
      ) : (
        <div className={styles.item}>
          {body}
          <span className={styles.chevron} aria-hidden />
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ simulador */

function Simulator({
  token,
  draft,
}: {
  token: string;
  draft: ReturnType<typeof draftBody> | null;
}) {
  const [price, setPrice] = useState('500');
  const [qty, setQty] = useState(1);
  const [channel, setChannel] = useState('WEB');
  const [method, setMethod] = useState('CARD');
  const [msi, setMsi] = useState('0');
  const [vat, setVat] = useState<'EXEMPT' | 'TAXED'>('EXEMPT');
  const [result, setResult] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const draftKey = draft ? JSON.stringify(draft) : '';

  const run = useCallback(async () => {
    const id = ++seq.current;
    try {
      const body = {
        price: Number(price) || 0,
        quantity: qty,
        channel,
        paymentMethod: method,
        installments: method === 'CARD' ? Number(msi) : 0,
        ticketVat: vat,
        draft: draftKey ? JSON.parse(draftKey) : null,
      };
      const r = await adminApi<Preview>('/pricing/charge-rules/preview', token, {
        method: 'POST',
        body: JSON.stringify(body),
        silent: true,
      });
      if (id === seq.current) {
        setResult(r);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError(e instanceof ApiError ? e.userMessage : 'Sin conexión.');
    }
  }, [price, qty, channel, method, msi, vat, draftKey, token]);

  useEffect(() => {
    const t = setTimeout(() => void run(), 220);
    return () => clearTimeout(t);
  }, [run]);

  const promoterGets = result
    ? result.subtotal -
      result.promoterLines
        .filter((l) => l.concept !== 'TICKET')
        .reduce((acc, l) => acc + l.amount + l.vat, 0)
    : 0;

  return (
    <div className={styles.sim}>
      <div className={styles.simHead}>
        <h2 className={styles.groupTitle}>Simulador</h2>
        {draft ? <span className={styles.draftTag}>Con tu cambio sin guardar</span> : null}
      </div>

      <div className={styles.simGrid}>
        <label className={styles.field}>
          <span>Precio del boleto</span>
          <span className={styles.moneyInput}>
            <span aria-hidden>$</span>
            <input
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ''))}
              aria-label="Precio del boleto"
            />
          </span>
        </label>
        <label className={styles.field}>
          <span>Boletos</span>
          <select value={qty} onChange={(e) => setQty(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.simRow}>
        <span className={styles.simLabel}>Canal</span>
        <Segment label="Canal" value={channel} options={CHANNEL_OPTIONS} onChange={setChannel} />
      </div>
      <div className={styles.simRow}>
        <span className={styles.simLabel}>Pago</span>
        <Segment
          label="Forma de pago"
          value={method}
          options={METHOD_OPTIONS}
          onChange={setMethod}
        />
      </div>
      <div className={styles.simGrid}>
        <label className={styles.field}>
          <span>Meses sin intereses</span>
          <select
            value={method === 'CARD' ? msi : '0'}
            disabled={method !== 'CARD'}
            onChange={(e) => setMsi(e.target.value)}
          >
            <option value="0">De contado</option>
            {[3, 6, 9, 12].map((n) => (
              <option key={n} value={n}>
                {n} meses
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>IVA del boleto</span>
          <select value={vat} onChange={(e) => setVat(e.target.value as 'EXEMPT' | 'TAXED')}>
            <option value="EXEMPT">Exento</option>
            <option value="TAXED">Gravado 16 %</option>
          </select>
        </label>
      </div>

      <div className={styles.receipt} aria-live="polite">
        {error ? <p className={frame.danger}>{error}</p> : null}
        {result ? (
          <>
            <dl className={styles.lines}>
              {result.buyerLines.map((l) => (
                <div key={l.concept + l.label} className={styles.line}>
                  <dt>
                    {l.label}
                    {l.quantity > 1 && l.concept !== 'ORDER_FEE' ? (
                      <span className={styles.times}> × {l.quantity}</span>
                    ) : null}
                  </dt>
                  <dd>{money(l.amount)}</dd>
                </div>
              ))}
              {result.taxes > 0 ? (
                <div className={styles.line}>
                  <dt>IVA</dt>
                  <dd>{money(result.taxes)}</dd>
                </div>
              ) : null}
            </dl>
            <div className={styles.total}>
              <span>Paga el comprador</span>
              <strong>{money(result.total)}</strong>
            </div>
            <div className={styles.promoter}>
              <span>Recibe el promotor</span>
              <span>{money(promoterGets)}</span>
            </div>
            {result.absorbedByPromoter > 0 ? (
              <p className={styles.note}>
                El promotor absorbe {money(result.absorbedByPromoter)} en cargos.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ editor */

const MODES: { value: Draft['mode']; label: string }[] = [
  { value: 'percent', label: '%' },
  { value: 'fixed', label: 'Fijo' },
  { value: 'mixed', label: '% + fijo' },
  { value: 'tiers', label: 'Escalones' },
];

function RuleEditor({
  token,
  role,
  row,
  draft,
  saved,
  onDraft,
  onClose,
  onSaved,
}: {
  token: string;
  role: string | null;
  row: ConceptRow;
  draft: Draft;
  saved: SavedRule[];
  onDraft: (d: Draft) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstField = useRef<HTMLInputElement | null>(null);
  const set = (patch: Partial<Draft>) => onDraft({ ...draft, ...patch });

  // La regla que ya existe en este nivel y canal (si hay) se cambia; si no, se crea.
  const existing = saved.find(
    (r) =>
      r.concept === row.concept &&
      r.enabled &&
      r.scope === draft.scope &&
      (r.channel ?? null) === (draft.channel ?? null)
  );

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = draftBody(draft, row.effective);
      if (existing) {
        await adminApi(`/pricing/charge-rules/${existing.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        await adminApi('/pricing/charge-rules', token, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : 'No se guardó. Revisa la conexión.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (!existing) return;
    setBusy(true);
    setError(null);
    try {
      await adminApi(`/pricing/charge-rules/${existing.id}`, token, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : 'No se apagó.');
    } finally {
      setBusy(false);
    }
  }

  const showPercent = draft.mode === 'percent' || draft.mode === 'mixed';
  const showFixed = draft.mode === 'fixed' || draft.mode === 'mixed';
  const buyerConcept = row.effective?.payer !== 'PROMOTER';

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="regla-titulo"
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.sheetHead}>
          <div>
            <h2 id="regla-titulo" className={styles.sheetTitle}>
              {row.label}
            </h2>
            <p className={frame.quiet}>
              Hoy: {valueText(row.effective)} · {row.effective?.source}
            </p>
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </header>

        <div className={styles.sheetBody}>
          <div className={styles.block}>
            <span className={styles.simLabel}>Dónde aplica</span>
            <Segment
              label="Nivel"
              value={draft.scope}
              options={[
                { value: 'ORGANIZATION', label: 'Mi organización' },
                ...(role === 'SUPER_ADMIN'
                  ? [{ value: 'PLATFORM' as const, label: 'Toda la plataforma' }]
                  : []),
              ]}
              onChange={(scope) => set({ scope })}
            />
            <span className={styles.simLabel}>Canal</span>
            <Segment
              label="Canal"
              value={draft.channel ?? 'ALL'}
              options={[{ value: 'ALL', label: 'Todos' }, ...CHANNEL_OPTIONS]}
              onChange={(c) => set({ channel: c === 'ALL' ? null : c })}
            />
          </div>

          <div className={styles.block}>
            <span className={styles.simLabel}>Forma</span>
            <Segment
              label="Forma"
              value={draft.mode}
              options={MODES}
              onChange={(mode) => set({ mode })}
            />
          </div>

          {draft.mode !== 'tiers' ? (
            <div className={styles.fields}>
              {showPercent ? (
                <NumberField
                  label="Porcentaje"
                  suffix="%"
                  value={draft.percent}
                  inputRef={firstField}
                  onChange={(percent) => set({ percent })}
                />
              ) : null}
              {showFixed ? (
                <NumberField
                  label="Monto fijo"
                  prefix="$"
                  value={draft.fixedAmount}
                  inputRef={showPercent ? undefined : firstField}
                  onChange={(fixedAmount) => set({ fixedAmount })}
                />
              ) : null}
              <NumberField
                label="Mínimo"
                prefix="$"
                value={draft.minAmount}
                placeholder="Sin mínimo"
                onChange={(minAmount) => set({ minAmount })}
              />
              <NumberField
                label="Máximo"
                prefix="$"
                value={draft.maxAmount}
                placeholder="Sin tope"
                onChange={(maxAmount) => set({ maxAmount })}
              />
            </div>
          ) : (
            <div className={styles.tiers}>
              <div className={styles.tierHead}>
                <span>Hasta</span>
                <span>%</span>
                <span>Fijo</span>
                <span />
              </div>
              {draft.tiers.map((t, i) => (
                <div key={i} className={styles.tierRow}>
                  <input
                    inputMode="decimal"
                    aria-label={`Escalón ${i + 1}: precio hasta`}
                    placeholder="Sin tope"
                    value={t.upTo}
                    onChange={(e) => {
                      const tiers = [...draft.tiers];
                      tiers[i] = { ...t, upTo: e.target.value };
                      set({ tiers });
                    }}
                  />
                  <input
                    inputMode="decimal"
                    aria-label={`Escalón ${i + 1}: porcentaje`}
                    value={t.percent}
                    onChange={(e) => {
                      const tiers = [...draft.tiers];
                      tiers[i] = { ...t, percent: e.target.value };
                      set({ tiers });
                    }}
                  />
                  <input
                    inputMode="decimal"
                    aria-label={`Escalón ${i + 1}: monto fijo`}
                    value={t.fixedAmount}
                    onChange={(e) => {
                      const tiers = [...draft.tiers];
                      tiers[i] = { ...t, fixedAmount: e.target.value };
                      set({ tiers });
                    }}
                  />
                  <button
                    type="button"
                    className={styles.removeTier}
                    aria-label={`Quitar escalón ${i + 1}`}
                    onClick={() => set({ tiers: draft.tiers.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={styles.addTier}
                onClick={() =>
                  set({ tiers: [...draft.tiers, { upTo: '', percent: '10', fixedAmount: '0' }] })
                }
              >
                Agregar escalón
              </button>
            </div>
          )}

          <div className={styles.fields}>
            <NumberField
              label="IVA del cargo"
              suffix="%"
              value={draft.vatRate}
              onChange={(vatRate) => set({ vatRate })}
            />
          </div>

          <ul className={styles.toggles}>
            {buyerConcept ? (
              <li>
                <span>Lo absorbe el promotor</span>
                <Switch
                  label="Lo absorbe el promotor"
                  on={draft.absorbedByPromoter}
                  onChange={(absorbedByPromoter) => set({ absorbedByPromoter })}
                />
              </li>
            ) : null}
            <li>
              <span>Se devuelve si se cancela</span>
              <Switch
                label="Se devuelve si se cancela"
                on={draft.refundable}
                onChange={(refundable) => set({ refundable })}
              />
            </li>
            {buyerConcept ? (
              <li>
                <span>Opcional (el comprador lo elige)</span>
                <Switch
                  label="Opcional"
                  on={draft.optional}
                  onChange={(optional) => set({ optional })}
                />
              </li>
            ) : null}
          </ul>

          <EditorPreview
            token={token}
            body={draftBody(draft, row.effective)}
            channel={draft.channel}
          />

          {error ? (
            <p className={frame.danger} role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer className={styles.sheetFoot}>
          {existing ? (
            <button
              type="button"
              className={styles.ghost}
              disabled={busy}
              onClick={() => void disable()}
            >
              Volver a lo heredado
            </button>
          ) : (
            <span />
          )}
          <TicketButton disabled={busy} onClick={() => void save()}>
            {busy ? 'Guardando…' : 'Guardar'}
          </TicketButton>
        </footer>
      </div>
    </div>
  );
}

const SAMPLE_PRICES = [150, 500, 1500, 5000];

/** Cuánto pagaría el comprador con el cambio, en cuatro precios típicos. Mismo cálculo que el checkout. */
function EditorPreview({
  token,
  body,
  channel,
}: {
  token: string;
  body: ReturnType<typeof draftBody>;
  channel: string | null;
}) {
  const key = JSON.stringify(body);
  const [rows, setRows] = useState<{ price: number; fees: number; total: number }[] | null>(null);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      void Promise.all(
        SAMPLE_PRICES.map((price) =>
          adminApi<Preview>('/pricing/charge-rules/preview', token, {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              price,
              quantity: 1,
              channel: channel ?? 'WEB',
              draft: JSON.parse(key),
            }),
          }).then((r) => ({ price, fees: r.fees + r.taxes, total: r.total }))
        )
      )
        .then((r) => alive && setRows(r))
        .catch(() => alive && setRows(null));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, channel, token]);

  if (!rows) return null;
  return (
    <div className={styles.block}>
      <span className={styles.simLabel}>Con este cambio</span>
      <table className={styles.sample}>
        <thead>
          <tr>
            <th scope="col">Boleto</th>
            <th scope="col">Cargo + IVA</th>
            <th scope="col">Paga</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.price}>
              <td>{money(r.price)}</td>
              <td>{money(r.fees)}</td>
              <td>{money(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  placeholder,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <span className={styles.moneyInput}>
        {prefix ? <span aria-hidden>{prefix}</span> : null}
        <input
          ref={inputRef}
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
        />
        {suffix ? <span aria-hidden>{suffix}</span> : null}
      </span>
    </label>
  );
}
