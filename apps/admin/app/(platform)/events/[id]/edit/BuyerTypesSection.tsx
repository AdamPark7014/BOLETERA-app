'use client';

import { useEffect, useState } from 'react';
import { Field, TicketButton, TicketState, formatCurrency } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { actionMessage } from '@/lib/user-message';
import { CheckField, ToggleRow } from '../../_ticket/fields';
import styles from '../../_ticket/frame.module.scss';
import own from './edit-sections.module.scss';

/** Zona del evento (lo que el API llama `offer`): solo se usa su nombre y su precio base. */
export type BuyerTypeZone = { id: string; name: string; basePrice: string };

type BuyerType = {
  id: string;
  eventId: string;
  name: string;
  discountPercent: number;
  offerIds: string[];
  maxPerOrder: number | null;
  requiresGeneral: boolean;
  doorNote: string | null;
  isActive: boolean;
  sortOrder: number;
  /** Boletos cobrados con este tipo. */
  soldTickets: number;
  /** Hay compras ligadas al tipo (cobradas o no). */
  hasOrders: boolean;
};

type Draft = {
  name: string;
  discountPercent: string;
  offerIds: string[];
  maxPerOrder: string;
  requiresGeneral: boolean;
  doorNote: string;
  isActive: boolean;
  sortOrder: string;
};
type DraftKey = keyof Draft;
type DraftErrors = Partial<Record<DraftKey, string>>;
type FormState = { mode: 'new' } | { mode: 'edit'; id: string; staleZones: number };

/** Mismos topes que valida el API. */
const NAME_MIN = 2;
const NAME_MAX = 40;
const NOTE_MAX = 120;
const MAX_PER_ORDER_TOP = 50;
const SORT_TOP = 999;

const FIELD_ORDER: DraftKey[] = [
  'name',
  'discountPercent',
  'offerIds',
  'maxPerOrder',
  'doorNote',
  'sortOrder',
];

const SAVE_FAILED = 'No se guardó. Revisa tu conexión e intenta de nuevo.';

function peso(value: number): string {
  const cents = Math.round(value * 100) / 100;
  return formatCurrency(cents, Number.isInteger(cents) ? 0 : 2);
}

function isWhole(text: string, min: number, max: number): boolean {
  if (text.trim() === '') return false;
  const value = Number(text);
  return Number.isInteger(value) && value >= min && value <= max;
}

function validate(draft: Draft): DraftErrors {
  const errors: DraftErrors = {};
  const name = draft.name.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    errors.name = `El nombre va de ${NAME_MIN} a ${NAME_MAX} letras. Por ejemplo: Niño, INAPAM.`;
  }
  if (!isWhole(draft.discountPercent, 1, 100)) {
    errors.discountPercent = 'El descuento es un porcentaje entero, de 1 a 100.';
  }
  if (draft.maxPerOrder.trim() !== '' && !isWhole(draft.maxPerOrder, 1, MAX_PER_ORDER_TOP)) {
    errors.maxPerOrder = `Va de 1 a ${MAX_PER_ORDER_TOP}, o déjalo vacío para no limitar.`;
  }
  if (draft.doorNote.trim().length > NOTE_MAX) {
    errors.doorNote = `La nota cabe en ${NOTE_MAX} caracteres.`;
  }
  if (!isWhole(draft.sortOrder, 0, SORT_TOP)) {
    errors.sortOrder = `El orden es un número de 0 a ${SORT_TOP}.`;
  }
  return errors;
}

function payload(draft: Draft, mode: 'create' | 'edit'): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: draft.name.trim(),
    discountPercent: Number(draft.discountPercent),
    offerIds: draft.offerIds,
    requiresGeneral: draft.requiresGeneral,
    isActive: draft.isActive,
    sortOrder: Number(draft.sortOrder),
  };
  const max = draft.maxPerOrder.trim();
  const note = draft.doorNote.trim();
  if (max) body.maxPerOrder = Number(max);
  else if (mode === 'edit') body.maxPerOrder = null;
  if (note) body.doorNote = note;
  else if (mode === 'edit') body.doorNote = null;
  return body;
}

/** Campo al que se refiere un mensaje del API, para pintarlo junto a él. */
function fieldForMessage(message: string): DraftKey | null {
  const text = message.toLowerCase();
  if (text.includes('puerta')) return 'doorNote';
  if (text.includes('nombre')) return 'name';
  if (text.includes('descuento')) return 'discountPercent';
  if (text.includes('zona')) return 'offerIds';
  if (text.includes('máximo') || text.includes('maximo')) return 'maxPerOrder';
  if (text.includes('orden')) return 'sortOrder';
  return null;
}

/**
 * «Platea $1,260 → Niño $630» con el precio base de cada zona donde aplica el tipo.
 * Es un ejemplo: no incluye cargos, promociones ni precio dinámico.
 */
function priceExamples(
  zones: BuyerTypeZone[],
  offerIds: string[],
  percent: number,
  typeName: string
): string | null {
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return null;
  const applicable = offerIds.length === 0 ? zones : zones.filter((z) => offerIds.includes(z.id));
  const lines = applicable
    .map((zone) => ({ zone, base: Number(zone.basePrice) }))
    .filter((item) => Number.isFinite(item.base) && item.base > 0)
    .slice(0, 2)
    .map(
      ({ zone, base }) =>
        `${zone.name} ${peso(base)} → ${typeName.trim() || 'Este tipo'} ${peso(base * (1 - percent / 100))}`
    );
  return lines.length ? lines.join('  ·  ') : null;
}

function zonesText(type: BuyerType, zones: BuyerTypeZone[]): string {
  if (type.offerIds.length === 0) return 'Aplica en todas las zonas';
  const names = zones.filter((zone) => type.offerIds.includes(zone.id)).map((zone) => zone.name);
  if (names.length === 0) return 'Aplica en una zona que ya no existe';
  return `Aplica en: ${names.join(', ')}`;
}

function soldText(type: BuyerType): string {
  if (type.soldTickets > 0) {
    return `${type.soldTickets.toLocaleString('es-MX')} ${type.soldTickets === 1 ? 'boleto vendido' : 'boletos vendidos'} con este tipo`;
  }
  return type.hasOrders ? 'Sin ventas cobradas todavía' : 'Todavía no se vende ninguno';
}

function emptyDraft(sortOrder: number): Draft {
  return {
    name: '',
    discountPercent: '',
    offerIds: [],
    maxPerOrder: '',
    requiresGeneral: false,
    doorNote: '',
    isActive: true,
    sortOrder: String(Math.min(SORT_TOP, Math.max(0, sortOrder))),
  };
}

/** Borrador de un tipo ya guardado; las zonas que ya no existen se descartan y se cuentan. */
function draftOf(type: BuyerType, zones: BuyerTypeZone[]): { draft: Draft; staleZones: number } {
  const known = new Set(zones.map((zone) => zone.id));
  const offerIds = type.offerIds.filter((id) => known.has(id));
  return {
    staleZones: type.offerIds.length - offerIds.length,
    draft: {
      name: type.name,
      discountPercent: String(type.discountPercent),
      offerIds,
      maxPerOrder: type.maxPerOrder == null ? '' : String(type.maxPerOrder),
      requiresGeneral: type.requiresGeneral,
      doorNote: type.doorNote ?? '',
      isActive: type.isActive,
      sortOrder: String(type.sortOrder),
    },
  };
}

/**
 * Tipos de comprador del evento (Niño, INAPAM, Estudiante…): descuentos sobre el precio de la zona.
 * El API calcula el precio al cobrar; aquí solo se definen las reglas y se ve lo vendido.
 */
export function BuyerTypesSection({
  eventId,
  token,
  zones,
  canWrite,
}: {
  eventId: string;
  token: string;
  zones: BuyerTypeZone[];
  canWrite: boolean;
}) {
  const base = `/events/manage/${eventId}/buyer-types`;
  const [types, setTypes] = useState<BuyerType[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(0));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    adminApi<BuyerType[]>(base, token)
      .then((list) => {
        if (!alive) return;
        setTypes(Array.isArray(list) ? list : []);
        setLoadError(null);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setLoadError(actionMessage(cause, 'Revisa tu conexión e intenta de nuevo.'));
      });
    return () => {
      alive = false;
    };
  }, [base, token, nonce]);

  function reload() {
    setNonce((current) => current + 1);
  }

  function focusField(key: DraftKey) {
    window.setTimeout(() => {
      // Las zonas son casillas: el foco va a la primera.
      const target =
        key === 'offerIds'
          ? document.querySelector<HTMLElement>('[id^="tipo-zona-"]')
          : document.getElementById(`tipo-${key}`);
      target?.focus();
    }, 0);
  }

  function openNew() {
    const next = (types ?? []).reduce((top, type) => Math.max(top, type.sortOrder), -1) + 1;
    setForm({ mode: 'new' });
    setDraft(emptyDraft(next));
    setErrors({});
    setFormError(null);
    setConfirmId(null);
    setRowError(null);
    setNotice(null);
    focusField('name');
  }

  function openEdit(type: BuyerType) {
    const { draft: next, staleZones } = draftOf(type, zones);
    setForm({ mode: 'edit', id: type.id, staleZones });
    setDraft(next);
    setErrors({});
    setFormError(null);
    setConfirmId(null);
    setRowError(null);
    setNotice(null);
    focusField('name');
  }

  function closeForm() {
    setForm(null);
    setErrors({});
    setFormError(null);
  }

  function setField<K extends DraftKey>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
  }

  function toggleZone(zoneId: string, on: boolean) {
    setField(
      'offerIds',
      on
        ? Array.from(new Set([...draft.offerIds, zoneId]))
        : draft.offerIds.filter((id) => id !== zoneId)
    );
  }

  async function submit() {
    if (!canWrite || !form || saving) return;
    const found = validate(draft);
    setErrors(found);
    const first = FIELD_ORDER.find((key) => found[key]);
    if (first) {
      focusField(first);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (form.mode === 'new') {
        await adminApi(base, token, {
          method: 'POST',
          body: JSON.stringify(payload(draft, 'create')),
        });
        setNotice(`Listo: «${draft.name.trim()}» ya se puede elegir al comprar.`);
      } else {
        await adminApi(`${base}/${form.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload(draft, 'edit')),
        });
        setNotice('Cambios guardados.');
      }
      closeForm();
      reload();
    } catch (cause) {
      const text = actionMessage(cause, SAVE_FAILED);
      const field = fieldForMessage(text);
      if (field) {
        setErrors({ [field]: text });
        focusField(field);
      } else {
        setFormError(text);
      }
    } finally {
      setSaving(false);
    }
  }

  async function setActive(type: BuyerType, active: boolean) {
    if (!canWrite || busyId) return;
    setBusyId(type.id);
    setRowError(null);
    setNotice(null);
    try {
      await adminApi(`${base}/${type.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: active }),
      });
      setConfirmId(null);
      setNotice(
        active
          ? `«${type.name}» se puede elegir otra vez.`
          : `«${type.name}» ya no se puede elegir al comprar.`
      );
      reload();
    } catch (cause) {
      setRowError({ id: type.id, text: actionMessage(cause, SAVE_FAILED) });
    } finally {
      setBusyId(null);
    }
  }

  async function remove(type: BuyerType) {
    if (!canWrite || busyId) return;
    setBusyId(type.id);
    setRowError(null);
    try {
      await adminApi(`${base}/${type.id}`, token, { method: 'DELETE' });
      setConfirmId(null);
      setNotice(`«${type.name}» se borró.`);
      reload();
    } catch (cause) {
      setRowError({
        id: type.id,
        text: actionMessage(cause, 'No se pudo borrar. Revisa tu conexión e intenta de nuevo.'),
      });
    } finally {
      setBusyId(null);
    }
  }

  const newOpen = form?.mode === 'new';
  const liveExample = priceExamples(
    zones,
    draft.offerIds,
    Number(draft.discountPercent),
    draft.name
  );

  const formView = (staleZones: number) => (
    <form
      className={own.form}
      noValidate
      aria-label={form?.mode === 'new' ? 'Nuevo tipo de comprador' : 'Editar tipo de comprador'}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className={styles.panelTitle}>
        {form?.mode === 'new' ? 'Nuevo tipo de comprador' : `Editar «${draft.name || 'tipo'}»`}
      </h3>
      <div className={own.formGrid}>
        <Field
          id="tipo-name"
          label="Nombre"
          hint="Como lo verá el comprador. Por ejemplo: Niño, INAPAM, Estudiante."
          value={draft.name}
          maxLength={NAME_MAX}
          autoComplete="off"
          error={errors.name}
          onChange={(event) => setField('name', event.target.value)}
        />
        <Field
          id="tipo-discountPercent"
          label="Descuento"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          step={1}
          trailing="%"
          hint="Cuánto se baja del precio de la zona. 100 % es gratis."
          value={draft.discountPercent}
          error={errors.discountPercent}
          onChange={(event) => setField('discountPercent', event.target.value)}
        />
        <div className={own.full}>
          <p className={own.zonesLabel}>Zonas donde aplica</p>
          {zones.length === 0 ? (
            <p className={styles.quiet}>
              Este evento todavía no tiene zonas. El tipo aplicará en todas las que agregues.
            </p>
          ) : (
            <div className={own.zones} role="group" aria-label="Zonas donde aplica">
              {zones.map((zone) => {
                const price = Number(zone.basePrice);
                return (
                  <CheckField
                    key={zone.id}
                    id={`tipo-zona-${zone.id}`}
                    label={zone.name}
                    hint={Number.isFinite(price) && price > 0 ? peso(price) : undefined}
                    checked={draft.offerIds.includes(zone.id)}
                    onChange={(on) => toggleZone(zone.id, on)}
                  />
                );
              })}
            </div>
          )}
          {errors.offerIds ? (
            <p className={styles.danger} role="alert" id="tipo-offerIds">
              {errors.offerIds}
            </p>
          ) : (
            <p className={own.zoneHint} id="tipo-offerIds">
              {staleZones > 0
                ? 'Las zonas que tenía este tipo ya no existen. Si no marcas ninguna, aplicará en todas.'
                : 'Si no marcas ninguna, aplica en todas las zonas.'}
            </p>
          )}
        </div>
        <Field
          id="tipo-maxPerOrder"
          label="Máximo por compra"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_PER_ORDER_TOP}
          step={1}
          placeholder="Sin límite"
          hint="Déjalo vacío si no hay límite."
          value={draft.maxPerOrder}
          error={errors.maxPerOrder}
          onChange={(event) => setField('maxPerOrder', event.target.value)}
        />
        <Field
          id="tipo-sortOrder"
          label="Orden en la lista"
          type="number"
          inputMode="numeric"
          min={0}
          max={SORT_TOP}
          step={1}
          hint="El 0 sale primero."
          value={draft.sortOrder}
          error={errors.sortOrder}
          onChange={(event) => setField('sortOrder', event.target.value)}
        />
        <div className={own.full}>
          <Field
            id="tipo-doorNote"
            label="Nota para la puerta"
            placeholder="Credencial INAPAM vigente"
            hint={`Lo que debe revisar quien escanea el boleto. ${draft.doorNote.length} de ${NOTE_MAX}.`}
            value={draft.doorNote}
            maxLength={NOTE_MAX}
            autoComplete="off"
            error={errors.doorNote}
            onChange={(event) => setField('doorNote', event.target.value)}
          />
        </div>
        <div className={own.full}>
          <ToggleRow
            label="Solo con un boleto general en la misma compra"
            hint="El comprador debe llevar al menos un boleto de precio normal, sin descuento."
            on={draft.requiresGeneral}
            onChange={(next) => setField('requiresGeneral', next)}
          />
        </div>
        <div className={own.full}>
          <ToggleRow
            label="Activo"
            hint="Si lo desactivas, ya no se puede elegir al comprar. Lo ya vendido no cambia."
            on={draft.isActive}
            onChange={(next) => setField('isActive', next)}
          />
        </div>
      </div>
      {liveExample ? <p className={own.example}>Ejemplo: {liveExample}</p> : null}
      {formError ? (
        <p className={styles.danger} role="alert">
          {formError}
        </p>
      ) : null}
      <div className={own.formActions}>
        <TicketButton type="submit" disabled={saving}>
          {saving ? 'Guardando…' : form?.mode === 'new' ? 'Guardar tipo' : 'Guardar cambios'}
        </TicketButton>
        <TicketButton variant="ghost" disabled={saving} onClick={closeForm}>
          Cancelar
        </TicketButton>
      </div>
    </form>
  );

  return (
    <section className={own.section} aria-labelledby="edit-buyers-title">
      <header className={own.head}>
        <h2 id="edit-buyers-title" className={own.title}>
          Tipos de comprador
        </h2>
        <p className={styles.quiet}>
          Descuentos sobre el precio de cada zona, como Niño, INAPAM o Estudiante. El comprador los
          elige al pagar y en la puerta se avisa qué revisar.
        </p>
      </header>

      {types === null && !loadError ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando tipos de comprador">
          <div className={styles.skeleton} style={{ height: 96 }} />
          <div className={styles.skeleton} style={{ height: 96 }} />
        </div>
      ) : null}

      {types === null && loadError ? (
        <TicketState
          kind="error"
          align="start"
          title="No pudimos cargar los tipos de comprador"
          body={loadError}
          action={
            <TicketButton
              variant="secondary"
              onClick={() => {
                setLoadError(null);
                reload();
              }}
            >
              Reintentar
            </TicketButton>
          }
        />
      ) : null}

      {types !== null ? (
        <>
          <p className={`${styles.quiet} ${own.note}`} role="status" aria-live="polite">
            {notice ?? ''}
          </p>

          {loadError ? (
            <p className={styles.danger} role="alert">
              No pudimos actualizar la lista: {loadError}
            </p>
          ) : null}

          {canWrite && !newOpen && types.length > 0 ? (
            <div>
              <TicketButton onClick={openNew}>Agregar tipo</TicketButton>
            </div>
          ) : null}

          {newOpen ? <div className={styles.panel}>{formView(0)}</div> : null}

          {types.length === 0 && !newOpen ? (
            <TicketState
              kind="empty"
              align="start"
              title="Todavía no hay tipos de comprador"
              body={
                canWrite
                  ? 'Agrega descuentos como Niño, INAPAM o Estudiante. Sin ellos, todos pagan el precio de la zona.'
                  : 'Este evento no tiene descuentos por tipo de comprador.'
              }
              action={
                canWrite ? (
                  <TicketButton onClick={openNew}>Agregar el primer tipo</TicketButton>
                ) : null
              }
            />
          ) : null}

          {types.length > 0 ? (
            <ul className={own.types} aria-label="Tipos de comprador">
              {types.map((type) => {
                if (form?.mode === 'edit' && form.id === type.id) {
                  return (
                    <li key={type.id} className={styles.panel}>
                      {formView(form.staleZones)}
                    </li>
                  );
                }
                const example = priceExamples(
                  zones,
                  type.offerIds,
                  type.discountPercent,
                  type.name
                );
                const busy = busyId === type.id;
                return (
                  <li key={type.id} className={own.type}>
                    <div className={own.typeHead}>
                      <div className={own.typeTitle}>
                        <p className={own.typeName}>{type.name}</p>
                        <span className={own.percent}>−{type.discountPercent} %</span>
                      </div>
                      <span className={type.isActive ? styles.chipOk : styles.chipWarn}>
                        {type.isActive ? 'Activo' : 'Desactivado'}
                      </span>
                    </div>
                    <ul className={own.facts}>
                      <li>{zonesText(type, zones)}</li>
                      {type.maxPerOrder != null ? (
                        <li>
                          Máximo {type.maxPerOrder} {type.maxPerOrder === 1 ? 'boleto' : 'boletos'}{' '}
                          por compra
                        </li>
                      ) : null}
                      {type.requiresGeneral ? (
                        <li>Solo con un boleto general en la misma compra</li>
                      ) : null}
                      {type.doorNote ? <li>En la puerta: {type.doorNote}</li> : null}
                      <li>{soldText(type)}</li>
                    </ul>
                    {example ? <p className={own.example}>Ejemplo: {example}</p> : null}

                    {canWrite ? (
                      <div className={own.typeActions}>
                        <TicketButton
                          variant="secondary"
                          aria-label={`Editar «${type.name}»`}
                          disabled={busy}
                          onClick={() => openEdit(type)}
                        >
                          Editar
                        </TicketButton>
                        <TicketButton
                          variant="ghost"
                          aria-label={`${type.isActive ? 'Desactivar' : 'Activar'} «${type.name}»`}
                          disabled={busy}
                          onClick={() => void setActive(type, !type.isActive)}
                        >
                          {type.isActive ? 'Desactivar' : 'Activar'}
                        </TicketButton>
                        <TicketButton
                          variant="ghost"
                          aria-label={`Borrar «${type.name}»`}
                          disabled={busy}
                          onClick={() => {
                            setConfirmId(type.id);
                            setRowError(null);
                            setNotice(null);
                          }}
                        >
                          Borrar
                        </TicketButton>
                      </div>
                    ) : null}

                    {rowError?.id === type.id && confirmId !== type.id ? (
                      <p className={styles.danger} role="alert">
                        {rowError.text}
                      </p>
                    ) : null}

                    {canWrite && confirmId === type.id ? (
                      <div
                        className={own.confirm}
                        role="group"
                        aria-label={`Borrar «${type.name}»`}
                      >
                        <p className={styles.rowTitle}>¿Borrar «{type.name}»?</p>
                        {type.hasOrders ? (
                          <p className={styles.quiet}>
                            Ya hay compras con este tipo
                            {type.soldTickets > 0
                              ? ` (${type.soldTickets.toLocaleString('es-MX')} ${type.soldTickets === 1 ? 'boleto vendido' : 'boletos vendidos'})`
                              : ''}
                            . Lo vendido conserva su nombre y su precio, pero se pierde el vínculo
                            con este tipo en los reportes. Te recomendamos desactivarlo en vez de
                            borrarlo: deja de ofrecerse y todo queda igual.
                          </p>
                        ) : (
                          <p className={styles.quiet}>
                            Todavía no se vende ningún boleto con este tipo. Si lo borras, deja de
                            ofrecerse.
                          </p>
                        )}
                        {rowError?.id === type.id ? (
                          <p className={styles.danger} role="alert">
                            {rowError.text}
                          </p>
                        ) : null}
                        <div className={own.confirmActions}>
                          {type.hasOrders && type.isActive ? (
                            <TicketButton
                              disabled={busy}
                              onClick={() => void setActive(type, false)}
                            >
                              {busy ? 'Un momento…' : 'Desactivar en vez de borrar'}
                            </TicketButton>
                          ) : null}
                          <TicketButton
                            variant="danger"
                            disabled={busy}
                            onClick={() => void remove(type)}
                          >
                            {busy
                              ? 'Borrando…'
                              : type.hasOrders
                                ? 'Borrar de todos modos'
                                : 'Sí, borrar'}
                          </TicketButton>
                          <TicketButton
                            variant="ghost"
                            disabled={busy}
                            onClick={() => {
                              setConfirmId(null);
                              setRowError(null);
                            }}
                          >
                            Cancelar
                          </TicketButton>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {!canWrite ? (
            <p className={styles.tertiary}>
              Solo lectura: tu rol puede ver los tipos de comprador, pero no cambiarlos.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
