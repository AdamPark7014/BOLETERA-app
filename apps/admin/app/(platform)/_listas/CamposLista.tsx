'use client';

import { useId, useState } from 'react';
import { V4Icon } from '@boletera/ui';
import { fechaTexto, importeLimpio, importeTexto } from './formato-campos';
import panel from './panel.module.scss';
import s from './campos-lista.module.scss';

/**
 * Importe en pesos: con el cursor dentro se edita el número; fuera se lee como dinero («$3,499.00»).
 * El valor que sale hacia el estado es siempre el número sin formato.
 */
export function CampoImporte({
  etiqueta,
  valor,
  onCambio,
  soloLectura,
  prefijo = '$',
  sufijo,
  error,
  ayuda,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  soloLectura?: boolean;
  prefijo?: string;
  sufijo?: string;
  error?: string;
  ayuda?: string;
}) {
  const [enfoque, setEnfoque] = useState(false);
  const idNota = useId();
  const id = useId();
  return (
    <div className={panel.campo}>
      <label htmlFor={id} className={s.etiqueta}>
        {etiqueta}
      </label>
      <div className={s.importe}>
        <span className={s.prefijo} aria-hidden="true">
          {prefijo}
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className={`${panel.num} ${s.numero}`}
          value={enfoque ? valor : importeTexto(valor)}
          readOnly={soloLectura}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idNota : undefined}
          onFocus={() => setEnfoque(true)}
          onBlur={() => setEnfoque(false)}
          onChange={(e) => onCambio(importeLimpio(e.target.value))}
        />
        {sufijo ? (
          <span className={s.sufijo} aria-hidden="true">
            {sufijo}
          </span>
        ) : null}
      </div>
      {error ? (
        <small id={idNota} className={s.mal}>
          {error}
        </small>
      ) : ayuda ? (
        <small id={idNota}>{ayuda}</small>
      ) : null}
    </div>
  );
}

/**
 * Fecha con el formato del panel («21 dic 2026, 18:00 h»). El selector del navegador se queda encima, invisible:
 * al tocar el campo abre el calendario del sistema, así que no se pierde teclado ni lector de pantalla.
 */
export function CampoFecha({
  etiqueta,
  valor,
  onCambio,
  conHora = true,
  soloLectura,
  error,
  ayuda,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  conHora?: boolean;
  soloLectura?: boolean;
  error?: string;
  ayuda?: string;
}) {
  const idNota = useId();
  const id = useId();
  return (
    <div className={panel.campo}>
      <label htmlFor={id} className={s.etiqueta}>
        {etiqueta}
      </label>
      <div className={`${s.fecha} ${soloLectura ? s.fechaFija : ''}`}>
        <span className={valor ? s.fechaTexto : s.fechaVacia}>{fechaTexto(valor, conHora)}</span>
        <V4Icon name="calendar-blank" size={18} />
        <input
          id={id}
          type={conHora ? 'datetime-local' : 'date'}
          className={s.fechaNativa}
          value={valor}
          disabled={soloLectura}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idNota : undefined}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.();
            } catch {
              /* el navegador no deja abrirlo desde aquí: queda el campo nativo */
            }
          }}
          onChange={(e) => onCambio(e.target.value)}
        />
      </div>
      {error ? (
        <small id={idNota} className={s.mal}>
          {error}
        </small>
      ) : ayuda ? (
        <small id={idNota}>{ayuda}</small>
      ) : null}
    </div>
  );
}
