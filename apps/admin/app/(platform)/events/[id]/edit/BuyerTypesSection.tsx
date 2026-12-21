'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { V4Button, V4Icon, V4Skeleton, V4State, formatCurrency } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { actionMessage } from '@/lib/user-message';
import { CampoTexto } from '../../../_v5/campos';
import { BarraAccion, Casilla, FilaInterruptor, type EstadoBarra } from './componentes';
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
  onDirtyChange,
}: {
  eventId: string;
  token: string;
  zones: BuyerTypeZone[];
  canWrite: boolean;
  /** Avisa a la pantalla si hay un tipo a medias (para advertir antes de salir). */
  onDirtyChange?: (sinGuardar: boolean) => void;
}) {
  const base = `/events/manage/${eventId}/buyer-types`;
  const [types, setTypes] = useState<BuyerType[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(0));
  // Cómo estaba el borrador al abrir el formulario: lo que cambió desde ahí es lo «sin guardar».
  const [draftInicial, setDraftInicial] = useState<Draft>(() => emptyDraft(0));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Un segundo toque rápido no manda otra petición: el candado se cierra en el mismo instante del toque.
  const candado = useRef(false);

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

  const sinGuardar = useMemo(
    () => form !== null && JSON.stringify(draft) !== JSON.stringify(draftInicial),
    [form, draft, draftInicial]
  );
  useEffect(() => {
    onDirtyChange?.(sinGuardar);
  }, [sinGuardar, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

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
    const nuevo = emptyDraft(next);
    setForm({ mode: 'new' });
    setDraft(nuevo);
    setDraftInicial(nuevo);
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
    setDraftInicial(next);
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
    if (!canWrite || !form || saving || candado.current) return;
    const found = validate(draft);
    setErrors(found);
    const first = FIELD_ORDER.find((key) => found[key]);
    if (first) {
      focusField(first);
      return;
    }
    candado.current = true;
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
      candado.current = false;
      setSaving(false);
    }
  }

  async function setActive(type: BuyerType, active: boolean) {
    if (!canWrite || busyId || candado.current) return;
    candado.current = true;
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
      candado.current = false;
      setBusyId(null);
    }
  }

  async function remove(type: BuyerType) {
    if (!canWrite || busyId || candado.current) return;
    candado.current = true;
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
      candado.current = false;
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
      id="tipo-form"
      className={own.tarjeta}
      noValidate
      aria-label={form?.mode === 'new' ? 'Nuevo tipo de comprador' : 'Editar tipo de comprador'}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header className={own.tarjetaCabeza}>
        <div>
          <h3 className={own.tarjetaTitulo}>
            {form?.mode === 'new' ? 'Nuevo tipo de comprador' : `Editar «${draft.name || 'tipo'}»`}
          </h3>
          <p className={own.tarjetaNota}>
            El descuento se calcula sobre el precio de cada zona donde aplica.
          </p>
        </div>
      </header>
      <div className={own.rejilla}>
        <CampoTexto
          id="tipo-name"
          etiqueta="Nombre"
          pista="Como lo verá el comprador. Por ejemplo: Niño, INAPAM, Estudiante."
          value={draft.name}
          maxLength={NAME_MAX}
          autoComplete="off"
          error={errors.name}
          onChange={(event) => setField('name', event.target.value)}
        />
        <CampoTexto
          id="tipo-discountPercent"
          etiqueta="Descuento"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          step={1}
          final={<span className={own.sufijo}>%</span>}
          pista="Cuánto se baja del precio de la zona. 100 % es gratis."
          value={draft.discountPercent}
          error={errors.discountPercent}
          onChange={(event) => setField('discountPercent', event.target.value)}
        />
        <div className={own.completo}>
          <p className={own.grupoEtiqueta} id="tipo-zonas-etiqueta">
            Zonas donde aplica
          </p>
          {zones.length === 0 ? (
            <p className={own.vacio}>
              Este evento todavía no tiene zonas. El tipo aplicará en todas las que agregues.
            </p>
          ) : (
            <div
              className={own.casillas}
              role="group"
              aria-labelledby="tipo-zonas-etiqueta"
              aria-describedby="tipo-offerIds"
            >
              {zones.map((zone) => {
                const price = Number(zone.basePrice);
                return (
                  <Casilla
                    key={zone.id}
                    id={`tipo-zona-${zone.id}`}
                    etiqueta={zone.name}
                    pista={Number.isFinite(price) && price > 0 ? peso(price) : undefined}
                    marcada={draft.offerIds.includes(zone.id)}
                    onChange={(on) => toggleZone(zone.id, on)}
                  />
                );
              })}
            </div>
          )}
          {errors.offerIds ? (
            <p className={own.errorTexto} role="alert" id="tipo-offerIds">
              <V4Icon name="warning" size={14} />
              {errors.offerIds}
            </p>
          ) : (
            <p className={own.pista} id="tipo-offerIds">
              {staleZones > 0
                ? 'Las zonas que tenía este tipo ya no existen. Si no marcas ninguna, aplicará en todas.'
                : 'Si no marcas ninguna, aplica en todas las zonas.'}
            </p>
          )}
        </div>
        <CampoTexto
          id="tipo-maxPerOrder"
          etiqueta="Máximo por compra"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_PER_ORDER_TOP}
          step={1}
          placeholder="Sin límite"
          pista="Déjalo vacío si no hay límite."
          value={draft.maxPerOrder}
          error={errors.maxPerOrder}
          onChange={(event) => setField('maxPerOrder', event.target.value)}
        />
        <CampoTexto
          id="tipo-sortOrder"
          etiqueta="Orden en la lista"
          type="number"
          inputMode="numeric"
          min={0}
          max={SORT_TOP}
          step={1}
          pista="El 0 sale primero."
          value={draft.sortOrder}
          error={errors.sortOrder}
          onChange={(event) => setField('sortOrder', event.target.value)}
        />
        <div className={own.completo}>
          <CampoTexto
            id="tipo-doorNote"
            etiqueta="Nota para la puerta"
            placeholder="Credencial INAPAM vigente"
            pista={`Lo que debe revisar quien escanea el boleto. ${draft.doorNote.length} de ${NOTE_MAX}.`}
            value={draft.doorNote}
            maxLength={NOTE_MAX}
            autoComplete="off"
            error={errors.doorNote}
            onChange={(event) => setField('doorNote', event.target.value)}
          />
        </div>
        <div className={own.completo}>
          <FilaInterruptor
            etiqueta="Solo con un boleto general en la misma compra"
            pista="El comprador debe llevar al menos un boleto de precio normal, sin descuento."
            encendido={draft.requiresGeneral}
            onChange={(next) => setField('requiresGeneral', next)}
          />
          <FilaInterruptor
            etiqueta="Activo"
            pista="Si lo desactivas, ya no se puede elegir al comprar. Lo ya vendido no cambia."
            encendido={draft.isActive}
            onChange={(next) => setField('isActive', next)}
          />
        </div>
      </div>
      {liveExample ? (
        <p className={own.ejemplo}>
          <V4Icon name="ticket" size={16} />
          Ejemplo: {liveExample}
        </p>
      ) : null}
      {formError ? (
        <p className={own.errorTexto} role="alert">
          <V4Icon name="warning" size={14} />
          {formError}
        </p>
      ) : null}
    </form>
  );

  const estado: EstadoBarra = saving
    ? { tono: 'guardando', texto: 'Guardando…' }
    : formError
      ? { tono: 'error', texto: formError }
      : form
        ? sinGuardar
          ? { tono: 'cambios', texto: 'Cambios sin guardar' }
          : {
              tono: 'limpio',
              texto:
                form.mode === 'new' ? 'Llena el nombre y el descuento' : 'Sin cambios por guardar',
            }
        : notice
          ? { tono: 'ok', texto: notice }
          : { tono: 'limpio', texto: 'Los descuentos se guardan al terminar cada tipo' };

  return (
    <div className={own.pila}>
      {types === null && !loadError ? (
        <div className={own.pila} aria-busy="true" aria-label="Cargando tipos de comprador">
          <V4Skeleton height={140} radius={22} />
          <V4Skeleton height={140} radius={22} />
        </div>
      ) : null}

      {types === null && loadError ? (
        <V4State
          kind="error"
          title="No pudimos cargar los tipos de comprador"
          action={
            <V4Button
              variant="secondary"
              onClick={() => {
                setLoadError(null);
                reload();
              }}
            >
              Reintentar
            </V4Button>
          }
        >
          {loadError}
        </V4State>
      ) : null}

      {types !== null ? (
        <>
          <p className={own.intro}>
            Descuentos sobre el precio de cada zona, como Niño, INAPAM o Estudiante. El comprador
            los elige al pagar y en la puerta se avisa qué revisar.
          </p>

          {loadError ? (
            <p className={own.errorBanda} role="alert">
              <V4Icon name="warning" size={16} />
              No pudimos actualizar la lista: {loadError}
            </p>
          ) : null}

          {newOpen ? formView(0) : null}

          {types.length === 0 && !newOpen ? (
            <V4State title="Todavía no hay tipos de comprador" icon="ticket">
              {canWrite
                ? 'Agrega descuentos como Niño, INAPAM o Estudiante. Sin ellos, todos pagan el precio de la zona.'
                : 'Este evento no tiene descuentos por tipo de comprador.'}
            </V4State>
          ) : null}

          {types.length > 0 ? (
            <ul className={own.tipos} aria-label="Tipos de comprador">
              {types.map((type) => {
                if (form?.mode === 'edit' && form.id === type.id) {
                  return <li key={type.id}>{formView(form.staleZones)}</li>;
                }
                const example = priceExamples(
                  zones,
                  type.offerIds,
                  type.discountPercent,
                  type.name
                );
                const busy = busyId === type.id;
                return (
                  <li key={type.id} className={own.tipo} data-activo={type.isActive}>
                    <div className={own.tipoCabeza}>
                      <div className={own.tipoTitulo}>
                        <p className={own.tipoNombre}>{type.name}</p>
                        <span className={own.porcentaje}>−{type.discountPercent} %</span>
                      </div>
                      <span className={own.insignia} data-tono={type.isActive ? 'ok' : 'aviso'}>
                        {type.isActive ? 'Activo' : 'Desactivado'}
                      </span>
                    </div>
                    <ul className={own.datos}>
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
                    {example ? <p className={own.ejemplo}>Ejemplo: {example}</p> : null}

                    {canWrite ? (
                      <div className={own.tipoAcciones}>
                        <V4Button
                          variant="secondary"
                          size="sm"
                          aria-label={`Editar «${type.name}»`}
                          disabled={busy}
                          onClick={() => openEdit(type)}
                        >
                          <V4Icon name="pencil-simple" size={16} />
                          Editar
                        </V4Button>
                        <V4Button
                          variant="ghost"
                          size="sm"
                          aria-label={`${type.isActive ? 'Desactivar' : 'Activar'} «${type.name}»`}
                          disabled={busy}
                          onClick={() => void setActive(type, !type.isActive)}
                        >
                          {type.isActive ? 'Desactivar' : 'Activar'}
                        </V4Button>
                        <V4Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Borrar «${type.name}»`}
                          disabled={busy}
                          onClick={() => {
                            setConfirmId(type.id);
                            setRowError(null);
                            setNotice(null);
                          }}
                        >
                          Borrar
                        </V4Button>
                      </div>
                    ) : null}

                    {rowError?.id === type.id && confirmId !== type.id ? (
                      <p className={own.errorTexto} role="alert">
                        <V4Icon name="warning" size={14} />
                        {rowError.text}
                      </p>
                    ) : null}

                    {canWrite && confirmId === type.id ? (
                      <div
                        className={own.confirmar}
                        role="group"
                        aria-label={`Borrar «${type.name}»`}
                      >
                        <p className={own.confirmarTitulo}>¿Borrar «{type.name}»?</p>
                        {type.hasOrders ? (
                          <p className={own.confirmarTexto}>
                            Ya hay compras con este tipo
                            {type.soldTickets > 0
                              ? ` (${type.soldTickets.toLocaleString('es-MX')} ${type.soldTickets === 1 ? 'boleto vendido' : 'boletos vendidos'})`
                              : ''}
                            . Lo vendido conserva su nombre y su precio, pero se pierde el vínculo
                            con este tipo en los reportes. Te recomendamos desactivarlo en vez de
                            borrarlo: deja de ofrecerse y todo queda igual.
                          </p>
                        ) : (
                          <p className={own.confirmarTexto}>
                            Todavía no se vende ningún boleto con este tipo. Si lo borras, deja de
                            ofrecerse.
                          </p>
                        )}
                        {rowError?.id === type.id ? (
                          <p className={own.errorTexto} role="alert">
                            <V4Icon name="warning" size={14} />
                            {rowError.text}
                          </p>
                        ) : null}
                        <div className={own.confirmarAcciones}>
                          {type.hasOrders && type.isActive ? (
                            <V4Button
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => void setActive(type, false)}
                            >
                              {busy ? 'Un momento…' : 'Desactivar en vez de borrar'}
                            </V4Button>
                          ) : null}
                          <V4Button
                            variant="danger"
                            size="sm"
                            disabled={busy}
                            onClick={() => void remove(type)}
                          >
                            {busy
                              ? 'Borrando…'
                              : type.hasOrders
                                ? 'Borrar de todos modos'
                                : 'Sí, borrar'}
                          </V4Button>
                          <V4Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setConfirmId(null);
                              setRowError(null);
                            }}
                          >
                            Cancelar
                          </V4Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {!canWrite ? (
            <p className={own.soloLectura}>
              <V4Icon name="lock-simple" size={16} />
              Solo lectura: tu rol puede ver los tipos de comprador, pero no cambiarlos.
            </p>
          ) : (
            <BarraAccion estado={estado}>
              {form ? (
                <>
                  <V4Button variant="ghost" disabled={saving} onClick={closeForm}>
                    Cancelar
                  </V4Button>
                  <V4Button type="submit" form="tipo-form" variant="primary" disabled={saving}>
                    {saving
                      ? 'Guardando…'
                      : form.mode === 'new'
                        ? 'Guardar tipo'
                        : 'Guardar cambios'}
                  </V4Button>
                </>
              ) : (
                <V4Button variant="primary" onClick={openNew}>
                  <V4Icon name="plus" size={16} />
                  Agregar tipo
                </V4Button>
              )}
            </BarraAccion>
          )}
        </>
      ) : null}
    </div>
  );
}
