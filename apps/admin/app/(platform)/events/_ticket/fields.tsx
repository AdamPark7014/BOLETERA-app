'use client';

import { useId, type ChangeEvent } from 'react';
import { Switch } from './controls';
import styles from './fields.module.scss';

/** Texto largo con la misma etiqueta, pozo y error que `Field`. */
export function TextAreaField({
  id,
  label,
  hint,
  error,
  value,
  maxLength,
  rows = 4,
  placeholder,
  onChange,
}: {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  value: string;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  onChange: (next: string) => void;
}) {
  const generated = useId();
  const fieldId = id ?? `${generated}-area`;
  const noteId = `${fieldId}-note`;
  return (
    <div className={styles.area}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <textarea
        id={fieldId}
        rows={rows}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? noteId : undefined}
        className={error ? `${styles.textarea} ${styles.invalid}` : styles.textarea}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
      />
      {error ? (
        <p id={noteId} className={styles.error} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={noteId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Casilla con texto: toda la fila se puede tocar (44 px como mínimo). */
export function CheckField({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id?: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const generated = useId();
  const fieldId = id ?? `${generated}-check`;
  return (
    <label htmlFor={fieldId} className={styles.check}>
      <input
        id={fieldId}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.checkText}>
        <span className={styles.checkLabel}>{label}</span>
        {hint ? <span className={styles.checkHint}>{hint}</span> : null}
      </span>
    </label>
  );
}

/** Interruptor con su texto a la vista (el `Switch` solo trae la etiqueta para lector de pantalla). */
export function ToggleRow({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className={styles.toggleRow}>
      <div className={styles.toggleText}>
        <p className={styles.toggleLabel}>{label}</p>
        {hint ? <p className={styles.toggleHint}>{hint}</p> : null}
      </div>
      <Switch on={on} label={label} onChange={onChange} />
    </div>
  );
}
