'use client';

import { useEffect, useState } from 'react';
import type { SeatMapData } from '@boletera/shared';
import { Field } from '@boletera/ui';
import { getSavedPlan, listSavedPlans, type SavedPlan } from '@/lib/platform-api';
import styles from './SavedPlansPicker.module.scss';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function Preview({ preview }: { preview: SavedPlan['preview'] }) {
  if (!preview) return <span className={styles.general}>De pie</span>;
  return (
    <svg
      className={styles.preview}
      viewBox={`-3 -3 ${preview.w + 6} ${preview.h + 6}`}
      aria-hidden="true"
      focusable="false"
    >
      {preview.puntos.map(([x, y, color], i) => (
        <circle key={i} cx={x} cy={y} r={1.3} fill={preview.colores[color]} />
      ))}
    </svg>
  );
}

/** Planos predeterminados de la organización: se busca, se elige y el editor recibe una copia. */
export function SavedPlansPicker({
  token,
  onApply,
}: {
  token: string;
  onApply: (map: SeatMapData) => void;
}) {
  const [plans, setPlans] = useState<SavedPlan[] | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    listSavedPlans(token).then(
      (rows) => {
        if (!alive) return;
        setPlans(rows);
        setError(null);
      },
      (err: unknown) => {
        if (alive)
          setError(err instanceof Error ? err.message : 'No se pudieron cargar los planos');
      }
    );
    return () => {
      alive = false;
    };
  }, [token, attempt]);

  const choose = async (plan: SavedPlan) => {
    setLoading(plan.id);
    setError(null);
    try {
      onApply((await getSavedPlan(token, plan.id)).mapData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el plano');
    } finally {
      setLoading(null);
    }
  };

  if (plans?.length === 0) return null;
  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown = (plans ?? []).filter((plan) => {
    const text = plain(`${plan.name} ${plan.venue.name} ${plan.venue.city}`);
    return words.every((word) => text.includes(word));
  });

  return (
    <div className={styles.root}>
      <Field
        label={plans ? `Planos guardados (${plans.length})` : 'Planos guardados'}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Busca por recinto o nombre"
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}{' '}
          {!plans ? (
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Reintentar
            </button>
          ) : null}
        </p>
      ) : null}
      {!plans && !error ? <p className={styles.quiet}>Cargando planos…</p> : null}
      {plans && shown.length === 0 ? (
        <p className={styles.quiet}>Ningún plano coincide con «{query}».</p>
      ) : null}
      <ul className={styles.list}>
        {shown.map((plan) => (
          <li key={plan.id}>
            <button
              type="button"
              className={styles.card}
              disabled={loading !== null}
              aria-busy={loading === plan.id}
              onClick={() => void choose(plan)}
            >
              <Preview preview={plan.preview} />
              <span className={styles.text}>
                <strong>{plan.name}</strong>
                {plan.venue.name !== plan.name ? <span>{plan.venue.name}</span> : null}
                <span>
                  {loading === plan.id
                    ? 'Abriendo…'
                    : `${plan.capacity.toLocaleString('es-MX')} lugares`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
