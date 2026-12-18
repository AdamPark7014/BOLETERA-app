'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Field } from '@boletera/ui';
import styles from './controls.module.scss';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

export function Param({ name, children }: { name: string; children: ReactNode }) {
  return <div data-param={name}>{children}</div>;
}

export function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={on ? styles.switchOn : styles.switch}
      onClick={() => onChange(!on)}
    >
      <span className={styles.knob} />
    </button>
  );
}

/** Acota un número tecleado a [min, max] y lo deja entero, como los botones − y +. */
function clampStep(next: number, min: number, max: number | null): number {
  const whole = Math.trunc(next);
  const floor = Math.max(min, whole);
  return max != null ? Math.min(max, floor) : floor;
}

export function Stepper({
  value,
  min,
  max,
  unit,
  label,
  editable = false,
  showBounds = true,
  onChange,
}: {
  value: number | null;
  min: number;
  max: number | null;
  unit?: string;
  label: string;
  /**
   * Muestra un campo numérico entre − y + para escribir la cifra directo. Opcional para no cambiar
   * las pantallas que ya usan el Stepper de solo botones.
   */
  editable?: boolean;
  /** Si es false, oculta la pista de rango (p. ej. «0–100 %»). */
  showBounds?: boolean;
  onChange: (next: number) => void;
}) {
  const atMin = value == null || value <= min;
  const atMax = max != null && value != null && value >= max;
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        aria-label={`Bajar ${label}`}
        disabled={atMin}
        onClick={() => onChange(Math.max(min, (value ?? min) - 1))}
      >
        −
      </button>
      {editable ? (
        <StepInput
          value={value}
          min={min}
          max={max}
          unit={unit}
          label={label}
          onChange={onChange}
        />
      ) : (
        <span className={styles.stepValue}>
          {value == null ? '—' : value}
          {unit && value != null ? unit : ''}
        </span>
      )}
      <button
        type="button"
        aria-label={`Subir ${label}`}
        disabled={atMax}
        onClick={() => {
          const next = value == null ? min : value + 1;
          onChange(max != null ? Math.min(max, next) : next);
        }}
      >
        +
      </button>
      {showBounds ? (
        <span className={styles.bounds}>
          {max != null ? `${min}–${max}${unit ?? ''}` : `Mínimo ${min}`}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Campo numérico del Stepper. Mientras se escribe, solo avisa cifras dentro del rango; al salir del campo
 * (o con Intro) acota lo escrito a [min, max]. Vacío o inválido vuelve al valor anterior; Esc lo descarta.
 */
function StepInput({
  value,
  min,
  max,
  unit,
  label,
  onChange,
}: {
  value: number | null;
  min: number;
  max: number | null;
  unit?: string;
  label: string;
  onChange: (next: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value == null ? '' : String(value));

  function commit() {
    if (draft == null) return;
    const parsed = draft.trim() === '' ? Number.NaN : Number(draft);
    setDraft(null);
    if (!Number.isFinite(parsed)) return;
    const next = clampStep(parsed, min, max);
    if (next !== value) onChange(next);
  }

  return (
    <span className={styles.stepField}>
      <input
        type="number"
        inputMode="numeric"
        className={styles.stepInput}
        aria-label={label}
        min={min}
        max={max ?? undefined}
        step={1}
        value={shown}
        placeholder="0"
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const parsed = text.trim() === '' ? Number.NaN : Number(text);
          if (
            Number.isInteger(parsed) &&
            parsed >= min &&
            (max == null || parsed <= max) &&
            parsed !== value
          ) {
            onChange(parsed);
          }
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            setDraft(null);
          }
        }}
        onWheel={(event) => event.currentTarget.blur()}
      />
      {unit ? (
        <span className={styles.stepUnit} aria-hidden="true">
          {unit}
        </span>
      ) : null}
    </span>
  );
}

export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <ul role="radiogroup" aria-label={label} className={styles.segment}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <li key={option.value} role="presentation">
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              className={selected ? styles.segmentOn : undefined}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Sin acentos ni mayúsculas: «huatulco» encuentra «Huatulco» y «jaguey», «Jagüey». */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function SheetSelect({
  label,
  value,
  placeholder,
  options,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string; hint?: string }[];
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value);
  const many = options.length > 12;
  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown =
    many && words.length
      ? options.filter((option) => {
          const text = plain(`${option.label} ${option.hint ?? ''}`);
          return words.every((word) => text.includes(word));
        })
      : options;

  // La lista flota sobre la página: se cierra al tocar fuera o con Esc, y el buscador recibe el foco.
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    box.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    // En el teléfono la lista queda a la vista, por encima de la barra inferior.
    box.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={box} className={cx(styles.select, open && styles.selectOpen)}>
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`${label}: ${current?.label ?? placeholder}`}
        onClick={() => setOpen((next) => !next)}
      >
        <span className={styles.triggerText}>{current?.label ?? placeholder}</span>
        {current?.hint ? <span className={styles.optionHint}>{current.hint}</span> : null}
      </button>
      {open ? (
        <div className={styles.sheet}>
          {many ? (
            <Field
              label="Buscar"
              kind="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          <div className={styles.sheetList} role="listbox" aria-label={label}>
            {shown.length === 0 ? (
              <p className={styles.sheetEmpty}>Nada con ese criterio.</p>
            ) : null}
            {shown.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                className={styles.option}
                aria-selected={option.value === value}
                onClick={() => {
                  onChange(option.value);
                  setQuery('');
                  setOpen(false);
                }}
              >
                <span className={styles.optionLabel}>{option.label}</span>
                {option.hint ? <span className={styles.optionHint}>{option.hint}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
