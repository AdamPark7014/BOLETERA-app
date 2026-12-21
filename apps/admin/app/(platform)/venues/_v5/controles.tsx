'use client';

import { useEffect, useId, useState } from 'react';
import { V4Icon } from '@boletera/ui';
import s from './ficha.module.scss';

/** Cifra entera con − y +, y el número editable: los aforos son de miles, escribirlos es lo normal. */
export function Paso({
  etiqueta,
  value,
  onChange,
  soloLectura,
}: {
  etiqueta: string;
  value: number;
  onChange: (next: number) => void;
  soloLectura?: boolean;
}) {
  const id = useId();
  const [texto, setTexto] = useState(String(value));
  const [enfocado, setEnfocado] = useState(false);
  useEffect(() => setTexto(String(value)), [value]);
  const fijar = (n: number) => onChange(Math.max(0, Math.trunc(n)));
  return (
    <div className={s.paso}>
      <label className={s.etiqueta} htmlFor={id}>
        {etiqueta}
      </label>
      <div className={s.pasoCaja}>
        <button
          type="button"
          className={s.pasoBoton}
          aria-label={`Bajar ${etiqueta}`}
          disabled={soloLectura || value <= 0}
          onClick={() => fijar(value - 1)}
        >
          <V4Icon name="minus" size={16} />
        </button>
        <input
          id={id}
          className={s.pasoNumero}
          inputMode="numeric"
          autoComplete="off"
          value={enfocado ? texto : value.toLocaleString('es-MX')}
          readOnly={soloLectura}
          onFocus={() => setEnfocado(true)}
          onChange={(e) => {
            const limpio = e.target.value.replace(/\D/g, '').slice(0, 9);
            setTexto(limpio);
            if (limpio !== '') fijar(Number(limpio));
          }}
          onBlur={() => {
            setEnfocado(false);
            setTexto(String(value));
          }}
        />
        <button
          type="button"
          className={s.pasoBoton}
          aria-label={`Subir ${etiqueta}`}
          disabled={soloLectura}
          onClick={() => fijar(value + 1)}
        >
          <V4Icon name="plus" size={16} />
        </button>
      </div>
    </div>
  );
}

export function Interruptor({
  encendido,
  etiqueta,
  onChange,
  soloLectura,
}: {
  encendido: boolean;
  etiqueta: string;
  onChange: (next: boolean) => void;
  soloLectura?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={encendido}
      aria-label={etiqueta}
      disabled={soloLectura}
      className={`${s.interruptor} ${encendido ? s.interruptorOn : ''}`}
      onClick={() => onChange(!encendido)}
    >
      <span className={s.perilla} />
    </button>
  );
}

/** Dato de solo lectura con el mismo marco que un campo. */
export function Dato({
  etiqueta,
  valor,
  mono,
}: {
  etiqueta: string;
  valor: string;
  mono?: boolean;
}) {
  return (
    <div className={s.dato}>
      <span className={s.etiqueta}>{etiqueta}</span>
      <span className={`${s.valor} ${mono ? s.mono : ''}`}>{valor}</span>
    </div>
  );
}
