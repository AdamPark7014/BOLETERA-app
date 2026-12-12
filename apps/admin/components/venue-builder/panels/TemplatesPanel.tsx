'use client';

import { memo, useState } from 'react';
import type { SeatMapData, SeatMapSection } from '@boletera/shared';
import {
  generateLayoutTemplate,
  generateRealVenue,
  REAL_VENUES,
  type LayoutTemplateId,
  type RealVenueId,
} from '@boletera/venue-engine';
import { replaceScene } from '../bulk/bulk-ops';
import { useEditor, useVenueBuilderStores } from '../store/store-context';
import type { TransformContext } from '../transform/transform-ops';
import { AiSuggestPanel } from './AiSuggestPanel';
import { PlanImportPanel } from './PlanImportPanel';
import { Field, PanelSection } from './Panel';
import styles from '../VenueBuilder.module.scss';

const TEMPLATES: Array<{ id: LayoutTemplateId; label: string; hint: string }> = [
  { id: 'arena', label: 'Arena', hint: 'Bowl alrededor del escenario' },
  { id: 'theater', label: 'Teatro', hint: 'Platea frontal + balcones' },
  { id: 'stadium', label: 'Estadio', hint: 'Capacidad alta por zonas' },
  { id: 'festival', label: 'Festival', hint: 'GA + perímetro' },
];

export type TemplatesPanelProps = {
  onApplyTemplate?: (template: LayoutTemplateId) => Promise<SeatMapData>;
  onAiSuggest?: (description: string) => Promise<SeatMapData | SeatMapSection[]>;
  onReadPlan?: (input: { file: string; capacity: number; notes: string }) => Promise<SeatMapData>;
};

export const TemplatesPanel = memo(function TemplatesPanel({
  onApplyTemplate,
  onAiSuggest,
  onReadPlan,
}: TemplatesPanelProps) {
  const stores = useVenueBuilderStores();
  const busy = useEditor((state) => state.busy);
  const [capacity, setCapacity] = useState(4000);
  const [error, setError] = useState<string | null>(null);

  const ctx: TransformContext = {
    editor: stores.editor,
    history: stores.history.getState(),
  };

  const apply = async (id: LayoutTemplateId) => {
    setError(null);
    stores.editor.getState().setBusy({ label: `Aplicando plantilla ${id}…`, progress: 0.3 });
    try {
      const next = onApplyTemplate
        ? await onApplyTemplate(id)
        : generateLayoutTemplate(id, { capacity });
      replaceScene(ctx, `Plantilla ${id}`, next);
      stores.editor.getState().setStatus(`Plantilla ${id} aplicada`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar la plantilla');
    } finally {
      stores.editor.getState().setBusy(null);
    }
  };

  // Recintos reales a escala (butaca por butaca, con alturas): se generan aquí y se guardan
  // como cualquier plano editado.
  const applyReal = (id: RealVenueId) => {
    const info = REAL_VENUES.find((v) => v.id === id);
    const label = info ? `${info.name} · ${info.configuration}` : id;
    setError(null);
    try {
      replaceScene(ctx, label, generateRealVenue(id));
      stores.editor.getState().setStatus(`${label} aplicado`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el recinto');
    }
  };

  return (
    <>
      {onReadPlan ? (
        <PlanImportPanel
          onReadPlan={onReadPlan}
          current={stores.editor.getState().scene}
          disabled={Boolean(busy)}
          onApply={(map) => {
            replaceScene(ctx, 'Mapa desde plano', map);
            stores.editor
              .getState()
              .setStatus(`Mapa desde plano aplicado (${map.sections.length} zonas)`);
          }}
        />
      ) : null}

      <PanelSection title="Recintos reales">
        <div className={styles.templateGrid}>
          {REAL_VENUES.map((venue) => (
            <button
              key={venue.id}
              type="button"
              className={styles.templateCard}
              disabled={Boolean(busy)}
              onClick={() => applyReal(venue.id)}
            >
              <strong>{venue.name}</strong>
              <span>
                {venue.configuration} · {venue.officialCapacity.toLocaleString('es-MX')} lugares
              </span>
            </button>
          ))}
        </div>
        <p className={styles.emptyHint}>
          Plano a escala con sus zonas, filas y alturas reales. Reemplaza el plano actual (se puede
          deshacer).
        </p>
      </PanelSection>

      <PanelSection title="Plantillas">
        <Field label="Capacidad objetivo">
          <input
            className={styles.input}
            type="number"
            min={100}
            step={100}
            value={capacity}
            onChange={(event) => setCapacity(Math.max(100, Number(event.target.value) || 100))}
          />
        </Field>
        <div className={styles.templateGrid}>
          {TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className={styles.templateCard}
              disabled={Boolean(busy)}
              onClick={() => void apply(template.id)}
            >
              <strong>{template.label}</strong>
              <span>{template.hint}</span>
            </button>
          ))}
        </div>
        <p className={styles.emptyHint}>
          {onApplyTemplate
            ? 'Se aplicará en el servidor y se sincronizará con el venue.'
            : 'Generación local con layout-templates del motor.'}
        </p>
      </PanelSection>

      {onAiSuggest ? (
        <AiSuggestPanel onAiSuggest={onAiSuggest} />
      ) : (
        <PanelSection title="IA de layout" defaultOpen={false}>
          <p className={styles.emptyHint}>
            Sin generador de IA conectado. Usa plantillas o conecta `onAiSuggest` /
            `useSuggestLayout` en la página del venue.
          </p>
        </PanelSection>
      )}

      {error && <p className={styles.errorText}>{error}</p>}
    </>
  );
});
