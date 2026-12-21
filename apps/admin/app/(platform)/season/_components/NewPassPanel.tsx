'use client';

import { useState } from 'react';
import { Field, ParameterCard, TicketButton } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { Param } from '../../events/_ticket/controls';
import styles from '../../events/_ticket/frame.module.scss';
import { slugify } from '../_lib/passes';

type FormState = {
  name: string;
  seasonLabel: string;
  price: string;
  startsAt: string;
  endsAt: string;
};

function today(offsetDays: number): string {
  const date = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Alta de abono: nombre, temporada, precio y vigencia. Al crearlo se abre para elegir las funciones
 * que incluye, que es donde un abono cobra sentido.
 */
export function NewPassPanel({
  orgId,
  token,
  onCreated,
  onClose,
}: {
  orgId: string;
  token: string;
  onCreated: (passId: string | null) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<FormState>({
    name: '',
    seasonLabel: '',
    price: '',
    startsAt: today(0),
    endsAt: today(365),
  });
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const price = Number(form.price);
  const errors = {
    name: form.name.trim().length < 3 ? 'Escribe el nombre del abono.' : undefined,
    seasonLabel: form.seasonLabel.trim() ? undefined : 'Escribe la temporada, por ejemplo «2027».',
    price: !form.price.trim() || !(price > 0) ? 'Indica un precio mayor que cero.' : undefined,
    endsAt:
      !form.startsAt || !form.endsAt || form.endsAt < form.startsAt
        ? 'La vigencia debe terminar después de empezar.'
        : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);
  const shown = (key: keyof typeof errors) => (attempted ? errors[key] : undefined);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  async function submit() {
    if (saving) return;
    setAttempted(true);
    if (invalid) {
      const first = (Object.keys(errors) as (keyof typeof errors)[]).find((key) => errors[key]);
      window.setTimeout(() => document.getElementById(`new-pass-${first}`)?.focus(), 0);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await adminApi<{ id?: string }>(`/season/org/${orgId}`, token, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          slug: `${slugify(form.name)}-${Date.now().toString(36)}`,
          seasonLabel: form.seasonLabel.trim(),
          price,
          startsAt: new Date(`${form.startsAt}T00:00:00`).toISOString(),
          endsAt: new Date(`${form.endsAt}T23:59:59`).toISOString(),
        }),
      });
      onCreated(created?.id ?? null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.userMessage : 'No se guardó. Revisa la conexión.');
      setSaving(false);
    }
  }

  return (
    <div className={styles.stack} style={{ marginBottom: 24 }}>
      <p className={styles.quiet}>
        El abono se crea sin funciones. Al terminar se abre para que elijas cuáles incluye.
      </p>
      <Param name="Nombre">
        <ParameterCard name="Nombre" value="" effect="">
          <Field
            id="new-pass-name"
            label="Nombre"
            hint="Como lo ve el público, por ejemplo «Abono Temporada 2027»."
            value={form.name}
            error={shown('name')}
            onChange={(event) => set('name', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Temporada">
        <ParameterCard name="Temporada" value="" effect="">
          <Field
            id="new-pass-seasonLabel"
            label="Temporada"
            value={form.seasonLabel}
            error={shown('seasonLabel')}
            onChange={(event) => set('seasonLabel', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Precio">
        <ParameterCard name="Precio del abono (MXN)" value="" effect="">
          <Field
            id="new-pass-price"
            label="Precio"
            inputMode="decimal"
            value={form.price}
            error={shown('price')}
            onChange={(event) => set('price', event.target.value.replace(/[^\d.]/g, ''))}
          />
        </ParameterCard>
      </Param>
      <Param name="Empieza">
        <ParameterCard name="Vigencia: empieza" value="" effect="">
          <Field
            id="new-pass-startsAt"
            label="Empieza"
            type="date"
            value={form.startsAt}
            onChange={(event) => set('startsAt', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Termina">
        <ParameterCard name="Vigencia: termina" value="" effect="">
          <Field
            id="new-pass-endsAt"
            label="Termina"
            type="date"
            value={form.endsAt}
            error={shown('endsAt')}
            onChange={(event) => set('endsAt', event.target.value)}
          />
        </ParameterCard>
      </Param>
      {error ? (
        <p className={styles.danger} role="alert">
          {error}
        </p>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        <TicketButton disabled={saving} onClick={() => void submit()}>
          {saving ? 'Creando…' : 'Crear abono'}
        </TicketButton>
        <TicketButton variant="ghost" disabled={saving} onClick={onClose}>
          Cancelar
        </TicketButton>
      </div>
    </div>
  );
}
