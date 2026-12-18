'use client';

import { memo, useId, useState } from 'react';
import type { SeatMapData } from '@boletera/shared';
import { diffLayouts, isEmptyProposal, type LayoutDiffSummary } from '../utils/layout-diff';
import { DiffSummary } from './AiSuggestPanel';
import { PlanMapPreview } from './PlanMapPreview';
import { Field, PanelSection } from './Panel';
import panelStyles from '../VenueBuilder.module.scss';
import styles from './AiSuggestPanel.module.scss';

export type PlanImportPanelProps = {
  onReadPlan: (input: { file: string; capacity: number; notes: string }) => Promise<SeatMapData>;
  /** Mapa actual, para mostrar qué cambia. */
  current: SeatMapData;
  /** Aplica la propuesta (el editor la guarda en su historial: se puede deshacer). */
  onApply: (map: SeatMapData) => void;
  disabled?: boolean;
};

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';
const MAX_BYTES = 5 * 1024 * 1024;

type Preview = { proposed: SeatMapData; diff: LayoutDiffSummary; source: string; isPdf: boolean };

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

/**
 * «Desde un plano»: el administrador sube la imagen o el PDF del recinto (el de la taquilla, un
 * croquis, una foto) y el número de lugares. La IA lee escenario, zonas y niveles; el motor dibuja
 * todas las butacas a escala con ese aforo exacto. La propuesta se ve junto al plano original y
 * solo se aplica al confirmar (y se puede deshacer).
 */
export const PlanImportPanel = memo(function PlanImportPanel({
  onReadPlan,
  current,
  onApply,
  disabled = false,
}: PlanImportPanelProps) {
  const titleId = useId();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [capacity, setCapacity] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const cap = Number(capacity);
  const canRun = Boolean(file) && Number.isFinite(cap) && cap >= 20 && !loading && !disabled;

  const pick = (next: File | null) => {
    setError(null);
    if (!next) return setFile(null);
    if (!ACCEPT.split(',').includes(next.type)) {
      setError('Sube una imagen PNG, JPG o WebP, o un PDF.');
      return;
    }
    if (next.size > MAX_BYTES) {
      setError('El archivo pesa más de 5 MB. Súbelo más ligero.');
      return;
    }
    setFile(next);
  };

  const run = async () => {
    if (!file || !canRun) return;
    setError(null);
    setLoading(true);
    try {
      const source = await readAsDataUrl(file);
      const proposed = await onReadPlan({ file: source, capacity: Math.round(cap), notes });
      if (isEmptyProposal(proposed)) {
        setError('No encontramos zonas en el plano. Prueba con una imagen más clara.');
        return;
      }
      const diff = diffLayouts(current, proposed);
      setPreview({ proposed, diff, source, isPdf: file.type === 'application/pdf' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el plano');
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    if (!preview) return;
    onApply(preview.proposed);
    setPreview(null);
  };

  return (
    <>
      <PanelSection title="Desde un plano (IA)">
        <Field label="Plano del recinto">
          <input
            id={fileId}
            className={panelStyles.input}
            type="file"
            accept={ACCEPT}
            disabled={loading}
            onChange={(event) => pick(event.target.files?.[0] ?? null)}
          />
        </Field>
        <Field label="Número de lugares">
          <input
            className={panelStyles.input}
            type="number"
            inputMode="numeric"
            min={20}
            max={120000}
            step={1}
            placeholder="Ej. 3500"
            value={capacity}
            disabled={loading}
            onChange={(event) => setCapacity(event.target.value)}
          />
        </Field>
        <Field label="Indicaciones (opcional; la IA las respeta al pie de la letra)">
          <textarea
            className={panelStyles.input}
            rows={3}
            maxLength={1500}
            value={notes}
            placeholder="Ej. 12 zonas; el balcón es segundo piso; la pista es de pie; VIP tiene 300 lugares"
            disabled={loading}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
        <div className={panelStyles.btnRow}>
          <button
            type="button"
            className={panelStyles.primaryBtn}
            disabled={!canRun}
            onClick={() => void run()}
          >
            {loading ? 'Leyendo el plano…' : 'Generar mapa'}
          </button>
        </div>
        <p className={panelStyles.emptyHint}>
          Sube la imagen o PDF del plano (el de la taquilla, un croquis o una foto) y cuántos
          lugares tiene. La IA reconoce escenario, zonas y pisos; el mapa sale a escala, con filas
          mirando al escenario y el aforo exacto.
        </p>
        {loading && (
          <p className={styles.loadingHint} role="status">
            Leyendo zonas y niveles… tarda de 15 a 40 segundos.
          </p>
        )}
      </PanelSection>

      {error && (
        <p className={panelStyles.errorText} role="alert">
          {error}
        </p>
      )}

      {preview && (
        <div
          className={styles.backdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={() => setPreview(null)}
        >
          <div className={styles.card} onClick={(event) => event.stopPropagation()}>
            <header className={styles.header}>
              <div>
                <h2 id={titleId}>Mapa leído del plano</h2>
                <p className={styles.promptEcho}>
                  {preview.proposed.sections.length} zonas ·{' '}
                  {preview.diff.capacityAfter.toLocaleString('es-MX')} lugares
                </p>
              </div>
              <button
                type="button"
                className={panelStyles.iconBtn}
                aria-label="Descartar"
                onClick={() => setPreview(null)}
              >
                ✕
              </button>
            </header>

            <div className={styles.sideBySide}>
              <figure className={styles.previewPane}>
                <figcaption className={styles.previewCaption}>Plano subido</figcaption>
                <div className={styles.previewHost} style={{ height: 'min(46vh, 22rem)' }}>
                  {preview.isPdf ? (
                    <p className={styles.previewEmpty}>PDF leído</p>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={preview.source}
                      alt="Plano subido"
                      className={styles.previewCanvas}
                      style={{ objectFit: 'contain', background: '#fff' }}
                    />
                  )}
                </div>
              </figure>
              <PlanMapPreview map={preview.proposed} label="Mapa generado" />
            </div>

            <section className={styles.diffSection} aria-label="Cambios frente al mapa actual">
              <h3 className={styles.diffTitle}>Frente al mapa actual</h3>
              <DiffSummary diff={preview.diff} />
              {current.sections.length > 0 && (
                <p className={panelStyles.emptyHint}>
                  Reemplaza el mapa actual. Puedes deshacerlo con Ctrl+Z.
                </p>
              )}
            </section>

            <div className={styles.actions}>
              <button
                type="button"
                className={panelStyles.ghostBtn}
                onClick={() => setPreview(null)}
              >
                Descartar
              </button>
              <button type="button" className={panelStyles.primaryBtn} onClick={apply}>
                Aplicar al mapa
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
