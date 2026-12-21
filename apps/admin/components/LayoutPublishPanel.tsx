'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, V4Button } from '@boletera/ui';
import type { LayoutPublishStatusValue } from '@boletera/shared';
import {
  archiveVenueLayout,
  getVenueLayoutWorkflow,
  publishVenueLayout,
  revertVenueLayoutDraft,
  rollbackVenueLayout,
  submitVenueLayoutReview,
  type VenueLayoutWorkflow,
} from '@/lib/platform-api';

const STATUS_LABEL: Record<LayoutPublishStatusValue, string> = {
  DRAFT: 'Borrador',
  IN_REVIEW: 'En revisión',
  PUBLISHED: 'Publicado',
  ARCHIVED: 'Archivo',
};

type Props = {
  venueId: string;
  token: string;
  /** Bloquea «Publicar mapa» si el editor reporta errores de validación. */
  validationOk?: boolean;
  validationErrorCount?: number;
  onWorkflowChange?: (workflow: VenueLayoutWorkflow) => void;
  onMapReload?: () => void;
  /** El encabezado de la página ya muestra versión y estado: aquí solo las acciones. */
  hideStatus?: boolean;
};

export function LayoutPublishPanel({
  venueId,
  token,
  validationOk = true,
  validationErrorCount = 0,
  onWorkflowChange,
  onMapReload,
  hideStatus = false,
}: Props) {
  const [workflow, setWorkflow] = useState<VenueLayoutWorkflow | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // El aviso al padre va por ref: si el padre pasa una función nueva en cada
  // render, depender de ella recreaba `refresh`, el efecto volvía a pedir el
  // workflow, el padre se re-renderizaba… y el API terminaba en 429.
  const onWorkflowChangeRef = useRef(onWorkflowChange);
  onWorkflowChangeRef.current = onWorkflowChange;

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const data = await getVenueLayoutWorkflow(token, venueId);
      setWorkflow(data);
      onWorkflowChangeRef.current?.(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el estado del mapa');
    } finally {
      setLoading(false);
    }
  }, [token, venueId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function runAction(key: string, fn: () => Promise<VenueLayoutWorkflow>, reloadMap = false) {
    setBusy(key);
    setError(null);
    try {
      const data = await fn();
      setWorkflow(data);
      onWorkflowChange?.(data);
      if (reloadMap) onMapReload?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en la operación');
    } finally {
      setBusy(null);
    }
  }

  if (loading && !workflow) {
    return (
      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--v4-tx-3, inherit)' }}>
        Cargando estado del plano…
      </p>
    );
  }

  if (!workflow) {
    return error ? (
      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--v4-bad, #b91c1c)' }}>{error}</p>
    ) : null;
  }

  const status = workflow.publishStatus;

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.5rem',
        alignItems: 'center',
        marginBottom: hideStatus ? 0 : '0.75rem',
      }}
    >
      {hideStatus ? null : (
        <span style={{ fontSize: '0.875rem', lineHeight: '20px' }}>
          {STATUS_LABEL[status]} · v{workflow.version}
          {workflow.salesLocked && (
            <>
              {' · '}
              <strong>Ventas activas</strong> ({workflow.soldTicketCount.toLocaleString('es-MX')}{' '}
              boletos)
            </>
          )}
        </span>
      )}

      {status === 'DRAFT' && (
        <V4Button
          type="button"
          variant="secondary"
          disabled={busy === 'review'}
          onClick={() => void runAction('review', () => submitVenueLayoutReview(token, venueId))}
        >
          Enviar a revisión
        </V4Button>
      )}

      {status === 'IN_REVIEW' && (
        <>
          <V4Button
            type="button"
            variant="secondary"
            disabled={busy === 'publish' || !validationOk}
            title={
              validationOk
                ? undefined
                : `${validationErrorCount} error(es) en el mapa — corrígelos en el panel Validación`
            }
            onClick={() => {
              if (!validationOk) {
                setError(
                  `No se puede publicar: ${validationErrorCount} error(es) pendientes en el mapa.`
                );
                return;
              }
              void runAction('publish', () => publishVenueLayout(token, venueId));
            }}
          >
            Publicar mapa
          </V4Button>
          <V4Button
            type="button"
            variant="ghost"
            disabled={busy === 'draft'}
            onClick={() => void runAction('draft', () => revertVenueLayoutDraft(token, venueId))}
          >
            Volver a borrador
          </V4Button>
        </>
      )}

      {status === 'PUBLISHED' && !workflow.salesLocked && (
        <V4Button
          type="button"
          variant="ghost"
          disabled={busy === 'archive'}
          onClick={() => void runAction('archive', () => archiveVenueLayout(token, venueId))}
        >
          Archivar
        </V4Button>
      )}

      <V4Button type="button" variant="ghost" onClick={() => setHistoryOpen(true)}>
        Historial ({workflow.snapshots.length})
      </V4Button>

      {error && (
        <span
          style={{
            fontSize: '0.875rem',
            lineHeight: '20px',
            color: 'var(--v4-bad, var(--danger))',
            width: '100%',
          }}
        >
          {error}
        </span>
      )}

      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Historial de versiones"
        description="Snapshots inmutables creados al publicar o antes de un rollback."
        footer={
          <V4Button type="button" variant="ghost" onClick={() => setHistoryOpen(false)}>
            Cerrar
          </V4Button>
        }
      >
        {workflow.snapshots.length === 0 ? (
          <p>No hay snapshots todavía. Publica el mapa para crear el primero.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {workflow.snapshots.map((snap) => (
              <li
                key={snap.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '0.5rem 0',
                  borderBottom: '1px solid var(--bl-border, #e5e5e5)',
                }}
              >
                <div>
                  <strong>v{snap.version}</strong>
                  {snap.label ? ` — ${snap.label}` : ''}
                  <div style={{ fontSize: '0.75rem', opacity: 0.75 }}>
                    {STATUS_LABEL[snap.publishStatus]} ·{' '}
                    {new Date(snap.createdAt).toLocaleString('es-MX')}
                  </div>
                </div>
                <V4Button
                  type="button"
                  variant="secondary"
                  disabled={workflow.salesLocked || busy === snap.id}
                  title={
                    workflow.salesLocked
                      ? 'Rollback bloqueado: hay ventas vinculadas'
                      : 'Restaurar esta versión'
                  }
                  onClick={() =>
                    void runAction(
                      snap.id,
                      () => rollbackVenueLayout(token, venueId, snap.id),
                      true
                    )
                  }
                >
                  Restaurar
                </V4Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
