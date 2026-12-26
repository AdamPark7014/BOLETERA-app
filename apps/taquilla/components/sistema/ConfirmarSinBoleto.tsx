'use client';

/**
 * Antes de devolver una venta cuyo cobro salió sin respuesta: un gerente pregunta al servidor, con su PIN, si quedó
 * vendida. Va dentro de la pantalla que lo pide (no en otra capa encima).
 */
import { useState, type FormEvent } from 'react';
import { ApiError } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { textoDeFalla, type VentaCongelada } from '@/lib/cobro-terminal';
import { consultarAntesDeDevolver, descartarVendida } from '@/lib/terminal-aparato';

const CAMPO = {
  minHeight: 56,
  padding: '0 14px',
  fontSize: 18,
  borderRadius: 12,
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
} as const;

export function ConfirmarSinBoleto({
  venta,
  claseBoton,
  onCambio,
}: {
  venta: VentaCongelada;
  claseBoton: string;
  /** La venta guardada cambió: hay que volver a leerla. */
  onCambio: () => void;
}) {
  const [pin, setPin] = useState('');
  const [preguntando, setPreguntando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [vendida, setVendida] = useState<{ folio: string | null } | null>(null);

  const preguntar = async (e: FormEvent) => {
    e.preventDefault();
    if (preguntando || pin.length < 4) return;
    setPreguntando(true);
    setAviso('');
    try {
      const r = await consultarAntesDeDevolver(venta, pin);
      if (r.tipo === 'PUEDE_DEVOLVER') onCambio();
      else if (r.tipo === 'VENDIDA') setVendida({ folio: r.folio });
      else if (r.tipo === 'EN_PROCESO') {
        setAviso(
          'La venta sigue en proceso. Espera un minuto y vuelve a preguntar.'
        );
      } else setAviso('No se pudo anotar la respuesta en este equipo. Vuelve a preguntar.');
    } catch (err) {
      const texto = friendlyError(err, 'No se pudo preguntar. Intenta de nuevo.');
      setAviso(err instanceof ApiError ? textoDeFalla(err.status, err.message, texto) : texto);
    } finally {
      setPin('');
      setPreguntando(false);
    }
  };

  if (vendida) {
    return (
      <div style={{ display: 'grid', gap: 12, width: '100%', fontSize: 17 }}>
        <p role="alert">
          <b>
            Sí quedó registrada{vendida.folio ? ` (folio ${vendida.folio})` : ''}: no devuelvas
            nada.
          </b>{' '}
          Entrega sus boletos desde Buscar.
        </p>
        <button
          type="button"
          className={claseBoton}
          onClick={() => {
            descartarVendida(venta);
            onCambio();
          }}
        >
          Entendido
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void preguntar(e)}
      style={{ display: 'grid', gap: 12, width: '100%', fontSize: 16 }}
    >
      <p>
        El cobro salió sin respuesta. <b>Antes de devolver</b>, un gerente confirma que no tiene
        boletos.
      </p>
      <label style={{ display: 'grid', gap: 6 }}>
        <span>PIN de gerente</span>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          style={CAMPO}
        />
      </label>
      {aviso ? <p role="alert">{aviso}</p> : null}
      <button type="submit" className={claseBoton} disabled={preguntando || pin.length < 4}>
        {preguntando ? 'Preguntando…' : 'Confirmar que no tiene boletos'}
      </button>
    </form>
  );
}
