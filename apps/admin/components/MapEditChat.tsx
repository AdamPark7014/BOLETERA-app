'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { SeatMapData } from '@boletera/shared';
import {
  applyMapEdits,
  summarizeMapForEdit,
  type MapEditOp,
  type MapZoneSummary,
} from '@boletera/venue-engine';
import { TicketButton } from '@boletera/ui';
import { PlanMapPreview } from './venue-builder/panels/PlanMapPreview';
import styles from './MapEditChat.module.scss';

export type MapEditRequest = {
  message: string;
  zones: MapZoneSummary[];
  history: { role: 'user' | 'assistant'; text: string }[];
};

type Props = {
  map: SeatMapData;
  onAsk: (input: MapEditRequest) => Promise<{ reply: string; ops: MapEditOp[] }>;
  onReadPlan?: (input: { file: string; capacity: number; notes: string }) => Promise<SeatMapData>;
  /** Aplica la propuesta al mapa (queda en el historial del editor: se puede deshacer). */
  onApply: (map: SeatMapData) => void;
};

type Turn = { id: number; role: 'user' | 'assistant'; text: string; error?: boolean };
type Proposal = { base: SeatMapData; map: SeatMapData; done: string[]; skipped: string[] };

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';
const MAX_BYTES = 5 * 1024 * 1024;

const capacityOf = (map: SeatMapData) =>
  map.sections.reduce((sum, zone) => sum + (zone.seats.length || zone.capacity || 0), 0);
const fmt = (value: number) => value.toLocaleString('es-MX');

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function examplesFor(map: SeatMapData): string[] {
  const first = map.sections[0];
  if (!first) return ['Hazme un teatro de 800 lugares', 'Arena de 5,000 lugares con 8 zonas'];
  const second = map.sections[1];
  return [
    `Quita la última fila de ${first.name}`,
    second ? `Junta ${first.name} y ${second.name}` : `Agrega dos filas a ${first.name}`,
    `Agrega una zona Palco de 40 butacas atrás de ${(second ?? first).name}`,
  ];
}

/**
 * Chat para editar el recinto: se escribe el cambio o se adjunta el plano actualizado. Nada toca el
 * mapa hasta aplicar la propuesta, y mientras no se aplique se puede seguir afinando por mensaje.
 */
export function MapEditChat({ map, onAsk, onReadPlan, onApply }: Props) {
  const fieldId = useId();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [capacity, setCapacity] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [stored, setStored] = useState<Proposal | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef(map);
  mapRef.current = map;
  const nextId = useRef(0);

  // Si el mapa cambió a mano después de la propuesta, aplicarla borraría ese cambio.
  const proposal = stored && stored.base === map ? stored : null;
  const cap = Number(capacity);
  const capOk = !file || (Number.isFinite(cap) && cap >= 20 && cap <= 120_000);
  const canSend = !busy && capOk && (Boolean(file) || text.trim().length > 0);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns, busy]);

  const say = (turn: Omit<Turn, 'id'>) =>
    setTurns((all) => [...all, { ...turn, id: (nextId.current += 1) }]);

  const clearFile = () => {
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const pick = (next: File | undefined) => {
    setFileError(null);
    if (!next) return;
    if (!ACCEPT.split(',').includes(next.type)) {
      setFileError('Adjunta una imagen PNG, JPG o WebP, o un PDF.');
      clearFile();
      return;
    }
    if (next.size > MAX_BYTES) {
      setFileError('El archivo pesa más de 5 MB. Adjunta uno más ligero.');
      clearFile();
      return;
    }
    setFile(next);
    const now = capacityOf(proposal?.map ?? map);
    setCapacity(now ? String(now) : '');
  };

  const readPlan = async (base: SeatMapData, plan: File, notes: string) => {
    if (!onReadPlan) return;
    const next = await onReadPlan({
      file: await readAsDataUrl(plan),
      capacity: Math.round(cap),
      notes,
    });
    if (!next.sections.length) {
      throw new Error('No encontré zonas en el plano. Prueba con una imagen más clara.');
    }
    setStored({
      base,
      map: next,
      done: [
        `Mapa nuevo leído del plano: ${next.sections.length} zonas y ${fmt(capacityOf(next))} lugares`,
      ],
      skipped: [],
    });
    say({ role: 'assistant', text: 'Leí el plano. Compara los dos mapas antes de aplicarlo.' });
    clearFile();
  };

  const ask = async (base: SeatMapData, message: string) => {
    // Con una propuesta abierta, el mensaje la afina en vez de empezar de nuevo.
    const work = proposal?.map ?? base;
    const answer = await onAsk({
      message,
      zones: summarizeMapForEdit(work),
      history: turns.filter((t) => !t.error).map(({ role, text: said }) => ({ role, text: said })),
    });
    const result = applyMapEdits(work, answer.ops);
    if (result.done.length) {
      setStored({
        base,
        map: result.map,
        done: [...(proposal?.done ?? []), ...result.done],
        skipped: result.skipped,
      });
    }
    const failed = result.done.length ? '' : result.skipped.join(' ');
    say({
      role: 'assistant',
      text: failed || answer.reply || 'No entendí el cambio. Dime la zona y qué quieres hacer.',
    });
  };

  const send = async (value = text) => {
    const message = value.trim();
    if (busy || !capOk || (!file && !message)) return;
    const base = mapRef.current;
    const plan = file;
    say({
      role: 'user',
      text: plan ? [`Plano: ${plan.name}`, message].filter(Boolean).join('. ') : message,
    });
    setText('');
    setBusy(plan ? 'Leyendo el plano. Tarda de 15 a 40 segundos…' : 'Preparando el cambio…');
    try {
      if (plan) await readPlan(base, plan, message);
      else await ask(base, message);
    } catch (err) {
      setText(message);
      say({
        role: 'assistant',
        error: true,
        text: err instanceof Error ? err.message : 'No se pudo. Tu mapa no cambió.',
      });
    } finally {
      setBusy(null);
    }
  };

  const apply = () => {
    if (!proposal) return;
    onApply(proposal.map);
    setStored(null);
    say({ role: 'assistant', text: 'Listo, ya está en el mapa. Guárdalo para conservarlo.' });
  };

  const discard = () => {
    setStored(null);
    say({ role: 'assistant', text: 'Descartado. El mapa quedó como estaba.' });
  };

  return (
    <section className={styles.root} aria-labelledby={`${fieldId}-title`}>
      <h3 id={`${fieldId}-title`} className={styles.title}>
        Editar con IA
      </h3>

      {turns.length ? (
        <div ref={logRef} className={styles.log} role="log" aria-live="polite" tabIndex={0}>
          {turns.map((turn) => (
            <p key={turn.id} className={styles.turn} data-role={turn.role} data-error={turn.error}>
              {turn.text}
            </p>
          ))}
          {busy ? <p className={styles.busy}>{busy}</p> : null}
        </div>
      ) : (
        <div className={styles.examples}>
          {examplesFor(map).map((example) => (
            <button key={example} type="button" onClick={() => void send(example)}>
              {example}
            </button>
          ))}
        </div>
      )}

      {proposal ? (
        <div className={styles.proposal}>
          <div className={styles.maps}>
            {map.sections.length ? (
              <PlanMapPreview map={map} label={`Ahora · ${fmt(capacityOf(map))} lugares`} />
            ) : null}
            <PlanMapPreview
              map={proposal.map}
              label={`Propuesta · ${fmt(capacityOf(proposal.map))} lugares`}
            />
          </div>
          <ul className={styles.changes}>
            {proposal.done.map((line, i) => (
              <li key={`${i}-${line}`}>{line}</li>
            ))}
            {proposal.skipped.map((line, i) => (
              <li key={`s-${i}-${line}`} data-skipped>
                {line}
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            <TicketButton variant="secondary" onClick={discard} disabled={Boolean(busy)}>
              Descartar
            </TicketButton>
            <TicketButton onClick={apply} disabled={Boolean(busy)}>
              Aplicar al mapa
            </TicketButton>
          </div>
        </div>
      ) : null}

      {file ? (
        <div className={styles.attached}>
          <span className={styles.fileName}>{file.name}</span>
          <label htmlFor={`${fieldId}-cap`}>Lugares</label>
          <input
            id={`${fieldId}-cap`}
            type="number"
            inputMode="numeric"
            min={20}
            max={120000}
            value={capacity}
            disabled={Boolean(busy)}
            aria-invalid={!capOk}
            onChange={(event) => setCapacity(event.target.value)}
          />
          <button type="button" onClick={clearFile} disabled={Boolean(busy)}>
            Quitar
          </button>
        </div>
      ) : null}
      {fileError ? (
        <p className={styles.error} role="alert">
          {fileError}
        </p>
      ) : null}

      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className={styles.srOnly} htmlFor={fieldId}>
          Qué quieres cambiar del recinto
        </label>
        <textarea
          id={fieldId}
          rows={2}
          maxLength={1500}
          value={text}
          disabled={Boolean(busy)}
          placeholder={file ? 'Indicaciones del plano (opcional)' : 'Escribe qué quieres cambiar'}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
        />
        <div className={styles.formActions}>
          {onReadPlan ? (
            <>
              <input
                ref={fileRef}
                className={styles.srOnly}
                type="file"
                accept={ACCEPT}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => pick(event.target.files?.[0])}
              />
              <TicketButton
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => fileRef.current?.click()}
              >
                Adjuntar plano
              </TicketButton>
            </>
          ) : null}
          <TicketButton type="submit" disabled={!canSend}>
            Enviar
          </TicketButton>
        </div>
      </form>
    </section>
  );
}
