'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, ParameterCard, TicketButton } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { Param } from '../../events/_ticket/controls';
import styles from '../../events/_ticket/frame.module.scss';

type FormState = { name: string; address: string; city: string; state: string; capacity: string };

const EMPTY: FormState = { name: '', address: '', city: '', state: '', capacity: '' };

/**
 * Alta de recinto: lo mínimo que pide el servidor (nombre, dirección, ciudad, estado y aforo).
 * El plano de butacas se arma después en el editor, adonde se llega al terminar.
 */
export function CreateVenuePanel({ token, onClose }: { token: string; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const capacity = Number(form.capacity);
  const errors = {
    name: form.name.trim().length < 3 ? 'Escribe el nombre del recinto.' : undefined,
    address: form.address.trim() ? undefined : 'Escribe la dirección.',
    city: form.city.trim() ? undefined : 'Escribe la ciudad.',
    state: form.state.trim() ? undefined : 'Escribe el estado.',
    capacity:
      form.capacity.trim() === '' || !Number.isInteger(capacity) || capacity <= 0
        ? 'Indica el aforo, un número entero mayor que cero.'
        : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  async function submit() {
    if (saving) return;
    setAttempted(true);
    if (invalid) {
      const first = (Object.keys(errors) as (keyof typeof errors)[]).find((key) => errors[key]);
      window.setTimeout(() => document.getElementById(`new-venue-${first}`)?.focus(), 0);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const venue = await adminApi<{ id: string }>('/admin/venues', token, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          address: form.address.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          totalCapacity: capacity,
        }),
      });
      router.push(`/venues/${venue.id}/map`);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se guardó. Revisa la conexión.'
      );
      setSaving(false);
    }
  }

  const shown = (key: keyof typeof errors) => (attempted ? errors[key] : undefined);

  return (
    <div className={styles.stack} style={{ marginBottom: 24 }}>
      <p className={styles.quiet}>
        Con estos datos se crea el recinto. Al terminar se abre el editor para dibujar su plano de
        butacas.
      </p>
      <Param name="Nombre">
        <ParameterCard name="Nombre" value="" effect="">
          <Field
            id="new-venue-name"
            label="Nombre"
            hint="Como lo conoce el público, por ejemplo «Teatro Principal»."
            value={form.name}
            error={shown('name')}
            onChange={(event) => set('name', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Dirección">
        <ParameterCard name="Dirección" value="" effect="">
          <Field
            id="new-venue-address"
            label="Dirección"
            autoComplete="street-address"
            value={form.address}
            error={shown('address')}
            onChange={(event) => set('address', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Ciudad">
        <ParameterCard name="Ciudad" value="" effect="">
          <Field
            id="new-venue-city"
            label="Ciudad"
            autoComplete="address-level2"
            value={form.city}
            error={shown('city')}
            onChange={(event) => set('city', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Estado">
        <ParameterCard name="Estado" value="" effect="">
          <Field
            id="new-venue-state"
            label="Estado"
            autoComplete="address-level1"
            value={form.state}
            error={shown('state')}
            onChange={(event) => set('state', event.target.value)}
          />
        </ParameterCard>
      </Param>
      <Param name="Aforo">
        <ParameterCard name="Aforo" value="" effect="">
          <Field
            id="new-venue-capacity"
            label="Aforo"
            hint="Personas que caben en total. Después lo ajustas con el plano."
            inputMode="numeric"
            value={form.capacity}
            error={shown('capacity')}
            onChange={(event) => set('capacity', event.target.value.replace(/[^\d]/g, ''))}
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
          {saving ? 'Creando…' : 'Crear y abrir el plano'}
        </TicketButton>
        <TicketButton variant="ghost" disabled={saving} onClick={onClose}>
          Cancelar
        </TicketButton>
      </div>
    </div>
  );
}
