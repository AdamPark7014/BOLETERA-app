'use client';

import { useEffect, useState } from 'react';
import { Field, Modal, TicketButton } from '@boletera/ui';
import { Segment } from '../events/_ticket/controls';
import { localInput, type Campaign } from './campaign-types';
import styles from './campaign-actions.module.scss';

export type EditValues = {
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  allocation: number;
  quantityPerUser: number;
  startsAt: string;
  endsAt: string;
};

const TYPE_NAME: Record<string, string> = {
  presale: 'Preventa',
  early_bird: 'Anticipada',
  loyalty: 'Lealtad',
};

function toDraft(item: Campaign) {
  return {
    name: item.name,
    discountType: (item.discountType === 'fixed' ? 'fixed' : 'percentage') as
      | 'percentage'
      | 'fixed',
    discountValue: String(item.discountValue),
    allocation: String(item.allocation),
    quantityPerUser: String(item.quantityPerUser),
    startsAt: item.startsAt ? localInput(new Date(item.startsAt)) : '',
    endsAt: item.endsAt ? localInput(new Date(item.endsAt)) : '',
  };
}

type EditDialogProps = {
  campaign: Campaign | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (values: EditValues) => void;
};

/** Editar nombre, descuento, cupo y fechas. El tipo no cambia: lo fija el código que ya se repartió. */
export function EditCampaignDialog({ campaign, busy, error, onClose, onSave }: EditDialogProps) {
  const [draft, setDraft] = useState(() => (campaign ? toDraft(campaign) : null));
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setDraft(campaign ? toDraft(campaign) : null);
    setProblem(null);
  }, [campaign]);

  function submit() {
    if (!campaign || !draft) return;
    const value = Number(draft.discountValue);
    const allocation = Number(draft.allocation);
    const perUser = Number(draft.quantityPerUser);
    if (!draft.name.trim()) return setProblem('Ponle un nombre a la campaña.');
    if (!Number.isFinite(value) || value < 0) {
      return setProblem('El descuento no puede ser negativo.');
    }
    if (draft.discountType === 'percentage' && value > 100) {
      return setProblem('Un porcentaje no pasa de 100.');
    }
    if (!Number.isInteger(allocation) || allocation < 0 || allocation > 100) {
      return setProblem('El cupo va de 0 a 100 boletos.');
    }
    if (allocation < campaign.redeemed) {
      return setProblem(`Ya se usaron ${campaign.redeemed}: el cupo no puede ser menor.`);
    }
    if (!Number.isInteger(perUser) || perUser < 1) {
      return setProblem('Cada persona puede usarla al menos 1 vez.');
    }
    if (!draft.startsAt || !draft.endsAt || new Date(draft.endsAt) <= new Date(draft.startsAt)) {
      return setProblem('El fin tiene que ser posterior al inicio.');
    }
    setProblem(null);
    onSave({
      name: draft.name.trim(),
      discountType: draft.discountType,
      discountValue: value,
      allocation,
      quantityPerUser: perUser,
      startsAt: new Date(draft.startsAt).toISOString(),
      endsAt: new Date(draft.endsAt).toISOString(),
    });
  }

  const shown = problem ?? error;

  return (
    <Modal
      open={campaign !== null}
      onClose={() => (busy ? undefined : onClose())}
      title="Editar campaña"
      description={
        campaign
          ? `${TYPE_NAME[campaign.type] ?? campaign.type}: el tipo no se cambia, los códigos ya repartidos siguen valiendo.`
          : undefined
      }
      size="lg"
      className={styles.dialog}
      dismissible={!busy}
      footer={
        <div className={styles.footer}>
          <TicketButton variant="ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </TicketButton>
          <TicketButton disabled={busy} onClick={submit}>
            {busy ? 'Guardando' : 'Guardar cambios'}
          </TicketButton>
        </div>
      }
    >
      {draft ? (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field
            label="Nombre"
            value={draft.name}
            onChange={(input) => setDraft({ ...draft, name: input.target.value })}
          />
          <Segment
            label="Tipo de descuento"
            value={draft.discountType}
            options={[
              { value: 'percentage', label: 'Porcentaje' },
              { value: 'fixed', label: 'Monto fijo' },
            ]}
            onChange={(next) => setDraft({ ...draft, discountType: next })}
          />
          <div className={styles.pair}>
            <Field
              label={draft.discountType === 'fixed' ? 'Descuento por boleto' : 'Descuento (%)'}
              type="number"
              inputMode="decimal"
              min={0}
              value={draft.discountValue}
              onChange={(input) => setDraft({ ...draft, discountValue: input.target.value })}
            />
            <Field
              label="Cupo (boletos)"
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              value={draft.allocation}
              onChange={(input) => setDraft({ ...draft, allocation: input.target.value })}
            />
          </div>
          <Field
            label="Usos por persona"
            type="number"
            inputMode="numeric"
            min={1}
            value={draft.quantityPerUser}
            onChange={(input) => setDraft({ ...draft, quantityPerUser: input.target.value })}
          />
          <div className={styles.pair}>
            <Field
              label="Desde"
              type="datetime-local"
              value={draft.startsAt}
              onChange={(input) => setDraft({ ...draft, startsAt: input.target.value })}
            />
            <Field
              label="Hasta"
              type="datetime-local"
              value={draft.endsAt}
              onChange={(input) => setDraft({ ...draft, endsAt: input.target.value })}
            />
          </div>
          {shown ? (
            <p className={styles.error} role="alert">
              {shown}
            </p>
          ) : null}
        </form>
      ) : null}
    </Modal>
  );
}

export type ConfirmKind = 'end' | 'delete';

type ConfirmDialogProps = {
  target: { kind: ConfirmKind; campaign: Campaign } | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

/** Terminar (no se reactiva) y eliminar (solo si nadie la usó) piden confirmación; lo demás es reversible. */
export function ConfirmCampaignDialog({
  target,
  busy,
  error,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const ending = target?.kind === 'end';
  return (
    <Modal
      open={target !== null}
      onClose={() => (busy ? undefined : onClose())}
      title={ending ? 'Terminar campaña' : 'Eliminar campaña'}
      description={
        target
          ? ending
            ? `«${target.campaign.name}» deja de aceptar su código en la tienda y no se puede reactivar. Lo que ya se canjeó se conserva.`
            : `«${target.campaign.name}» se borra junto con su código. Solo se puede si nadie la ha usado.`
          : undefined
      }
      size="md"
      className={styles.dialog}
      dismissible={!busy}
      footer={
        <div className={styles.footer}>
          <TicketButton variant="ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </TicketButton>
          <TicketButton variant="danger" disabled={busy} onClick={onConfirm}>
            {busy ? 'Un momento' : ending ? 'Terminar' : 'Eliminar'}
          </TicketButton>
        </div>
      }
    >
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}
