'use client';

import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { fieldIssue, zoneNote } from '@boletera/shared';
import { V4Icon } from '@boletera/ui';
import s from './campos.module.scss';

type BaseProps = {
  etiqueta: string;
  /** Texto chico junto a la etiqueta, por ejemplo «(opcional)». */
  nota?: string;
  obligatorio?: boolean;
  /** Pista neutra debajo del control. */
  pista?: string;
  /** De dónde salió el dato («Del texto: «…»»): se pinta con la chispa de la IA. */
  origen?: string;
  /** Pide completar un dato que no venía: el control sale con borde de aviso. */
  aviso?: string;
  error?: string;
  className?: string;
  /** En una fila de tabla la etiqueta la lleva el encabezado de la columna: aquí solo la leen los lectores de pantalla. */
  ocultarEtiqueta?: boolean;
};

function Marco({
  id,
  etiqueta,
  nota,
  obligatorio,
  pista,
  origen,
  aviso,
  error,
  className,
  ocultarEtiqueta,
  advertido,
  children,
}: BaseProps & { id: string; advertido?: boolean; children: ReactNode }) {
  return (
    <div className={`${s.campo} ${advertido || aviso ? s.advertido : ''} ${className ?? ''}`}>
      <label className={ocultarEtiqueta ? s.soloLector : s.etiqueta} htmlFor={id}>
        {etiqueta}
        {obligatorio ? (
          <span className={s.obligatorio} aria-hidden="true">
            *
          </span>
        ) : null}
        {nota ? (
          <>
            {' '}
            <small>{nota}</small>
          </>
        ) : null}
      </label>
      {children}
      {error ? (
        <p className={s.error} id={`${id}-nota`} role="alert">
          <V4Icon name="warning" size={14} />
          {error}
        </p>
      ) : aviso ? (
        <p className={s.aviso} id={`${id}-nota`}>
          <V4Icon name="warning" size={14} />
          {aviso}
        </p>
      ) : origen ? (
        <p className={s.origen} id={`${id}-nota`}>
          <V4Icon name="sparkle" size={14} />
          {origen}
        </p>
      ) : pista ? (
        <p className={s.pista} id={`${id}-nota`}>
          {pista}
        </p>
      ) : null}
    </div>
  );
}

function nota(p: BaseProps, id: string) {
  return p.error || p.aviso || p.origen || p.pista ? `${id}-nota` : undefined;
}

export function CampoTexto({
  etiqueta,
  nota: notaChica,
  obligatorio,
  pista,
  origen,
  aviso,
  error,
  className,
  ocultarEtiqueta,
  id: idProp,
  final,
  ...input
}: BaseProps &
  InputHTMLAttributes<HTMLInputElement> & {
    /** Control al final del campo (por ejemplo «Mostrar» en una contraseña). */
    final?: ReactNode;
  }) {
  const generado = useId();
  const id = idProp ?? generado;
  const base = {
    etiqueta,
    nota: notaChica,
    obligatorio,
    pista,
    origen,
    aviso,
    error,
    ocultarEtiqueta,
  };
  return (
    <Marco id={id} {...base} className={className}>
      <div className={`${s.caja} ${final ? s.conFinal : ''}`}>
        <input
          id={id}
          className={s.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={nota(base, id)}
          aria-required={obligatorio || undefined}
          {...input}
        />
        {final ? <span className={s.final}>{final}</span> : null}
      </div>
    </Marco>
  );
}

export function CampoArea({
  etiqueta,
  nota: notaChica,
  obligatorio,
  pista,
  origen,
  aviso,
  error,
  className,
  ocultarEtiqueta,
  id: idProp,
  ...area
}: BaseProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generado = useId();
  const id = idProp ?? generado;
  const base = {
    etiqueta,
    nota: notaChica,
    obligatorio,
    pista,
    origen,
    aviso,
    error,
    ocultarEtiqueta,
  };
  return (
    <Marco id={id} {...base} className={className}>
      <div className={s.caja}>
        <textarea
          id={id}
          className={`${s.control} ${s.area}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={nota(base, id)}
          {...area}
        />
      </div>
    </Marco>
  );
}

/** Lo que dice el campo cuando la hora tiene que ver con la zona del recinto. */
const AVISO_HORARIO = {
  gap: 'Esa hora no existe ese día por el cambio de horario; se guarda a la siguiente que sí existe.',
  ambiguous: 'Esa hora ocurre dos veces por el cambio de horario; se guarda la primera.',
} as const;

export function CampoFechaHora({
  etiqueta,
  nota: notaChica,
  obligatorio,
  pista: pistaProp,
  origen,
  aviso: avisoProp,
  error,
  className,
  ocultarEtiqueta,
  id: idProp,
  zona,
  ...input
}: BaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    /**
     * Zona horaria del recinto en la que se lee lo que se teclea. Si no es la de Ciudad de México, el campo lo dice
     * («Hora de Cancún») y avisa de las horas que no existen o se repiten en un cambio de horario.
     */
    zona?: string | null;
  }) {
  const generado = useId();
  const id = idProp ?? generado;
  const dicha = zona === undefined ? null : zoneNote(zona);
  const pista = dicha
    ? `${pistaProp ? `${pistaProp} · ` : ''}${dicha.charAt(0).toUpperCase()}${dicha.slice(1)}`
    : pistaProp;
  const problema = zona === undefined ? null : fieldIssue(String(input.value ?? ''), zona);
  const aviso = avisoProp ?? (problema ? AVISO_HORARIO[problema] : undefined);
  const base = {
    etiqueta,
    nota: notaChica,
    obligatorio,
    pista,
    origen,
    aviso,
    error,
    ocultarEtiqueta,
  };
  return (
    <Marco id={id} {...base} className={className}>
      <div className={`${s.caja} ${s.conIcono}`}>
        <V4Icon name="calendar-blank" size={18} className={s.icono} />
        <input
          id={id}
          type="datetime-local"
          className={s.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={nota(base, id)}
          {...input}
        />
      </div>
    </Marco>
  );
}

export function CampoDinero({
  etiqueta,
  nota: notaChica,
  obligatorio,
  pista,
  origen,
  aviso,
  error,
  className,
  ocultarEtiqueta,
  id: idProp,
  ...input
}: BaseProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const generado = useId();
  const id = idProp ?? generado;
  const base = {
    etiqueta,
    nota: notaChica,
    obligatorio,
    pista,
    origen,
    aviso,
    error,
    ocultarEtiqueta,
  };
  return (
    <Marco id={id} {...base} className={className}>
      <div className={`${s.caja} ${s.conPrefijo} ${s.conSufijo}`}>
        <span className={s.prefijo} aria-hidden="true">
          $
        </span>
        <input
          id={id}
          inputMode="decimal"
          className={s.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={nota(base, id)}
          {...input}
        />
        <span className={s.sufijo} aria-hidden="true">
          MXN
        </span>
      </div>
    </Marco>
  );
}

export function CampoSeleccion({
  etiqueta,
  nota: notaChica,
  obligatorio,
  pista,
  origen,
  aviso,
  error,
  className,
  ocultarEtiqueta,
  id: idProp,
  children,
  ...select
}: BaseProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const generado = useId();
  const id = idProp ?? generado;
  const base = {
    etiqueta,
    nota: notaChica,
    obligatorio,
    pista,
    origen,
    aviso,
    error,
    ocultarEtiqueta,
  };
  return (
    <Marco id={id} {...base} className={className}>
      <div className={`${s.caja} ${s.conCaret}`}>
        <select
          id={id}
          className={s.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={nota(base, id)}
          {...select}
        >
          {children}
        </select>
        <V4Icon name="caret-down" size={16} className={s.caret} />
      </div>
    </Marco>
  );
}
