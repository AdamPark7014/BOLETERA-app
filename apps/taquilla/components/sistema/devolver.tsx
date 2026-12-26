'use client';

/**
 * «Registrar devolución»: la referencia de la devolución (o que la tarjeta se devolvió en efectivo del cajón), el motivo
 * y el PIN de gerente. Sin conexión el PIN no se puede comprobar y no se pide: queda en la caja y se registra al volver
 * la señal. Lo usan el paso de la terminal y «Devuelve $X».
 */
import { useCallback, useState, type CSSProperties } from 'react';
import type { ResultadoDeDevolver } from '@/lib/terminal-aparato';

/** El mínimo que pide el API. */
const LETRAS_MOTIVO = 8;

type Marcar = (
  referencia: string,
  gerente?: { pin: string; motivo: string },
  enEfectivo?: boolean
) => Promise<ResultadoDeDevolver>;

/**
 * `soloEfectivo`: la venta se cobró toda en efectivo; no hay referencia de terminal que pedir. `rechazada`: además el
 * servidor la rechazó: se devuelve con un toque, y el PIN solo aparece si el servidor lo pide.
 */
export function useDevolucion(soloEfectivo = false, rechazada = soloEfectivo) {
  const [referencia, setReferencia] = useState('');
  const [marcadoEnEfectivo, setEnEfectivo] = useState(false);
  const enEfectivo = soloEfectivo || marcadoEnEfectivo;
  const [pin, setPin] = useState('');
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [pidePin, setPidePin] = useState(false);
  const conRed = typeof navigator === 'undefined' || navigator.onLine;
  const unToque = soloEfectivo && rechazada && conRed && !pidePin;
  const listo = Boolean(
    (referencia.trim() || enEfectivo) &&
    !enviando &&
    (!conRed || unToque || (pin.length >= 4 && motivo.trim().length >= LETRAS_MOTIVO))
  );
  // Con el botón apagado se dice qué falta: en pantallas bajas los campos quedan debajo del pliegue.
  const pide = conRed && !unToque;
  const faltan = [
    !referencia.trim() && !enEfectivo ? 'la referencia' : '',
    pide && pin.length < 4 ? 'el PIN de gerente' : '',
    pide && motivo.trim().length < LETRAS_MOTIVO ? 'el motivo' : '',
  ].filter(Boolean);
  const falta = faltan.length ? `Falta ${faltan.join(', ').replace(/, ([^,]*)$/, ' y $1')}.` : '';
  const reiniciar = useCallback(() => {
    setReferencia('');
    setEnEfectivo(false);
    setPin('');
    setMotivo('');
    setAviso('');
    setPidePin(false);
  }, []);
  const confirmar = async (marcar: Marcar) => {
    if (!listo) return;
    setEnviando(true);
    setAviso('');
    try {
      const gerente = conRed && !unToque ? { pin, motivo: motivo.trim() } : undefined;
      const r = await marcar(referencia, gerente, enEfectivo);
      if (r.tipo === 'PIDE_PIN') {
        setPidePin(true);
        setAviso(r.texto ?? 'Esta devolución la registra un gerente con su PIN y un motivo.');
      } else if (r.tipo === 'AVISO') setAviso(r.texto);
    } finally {
      setPin('');
      setEnviando(false);
    }
  };
  return {
    referencia,
    setReferencia,
    soloEfectivo,
    enEfectivo,
    setEnEfectivo,
    pin,
    setPin,
    motivo,
    setMotivo,
    conRed,
    aviso,
    setAviso,
    enviando,
    unToque,
    listo,
    falta,
    reiniciar,
    confirmar,
  };
}

export function CamposDeDevolucion({
  d,
  clase,
  estilo,
  estiloCampo,
  autoFocus,
}: {
  d: ReturnType<typeof useDevolucion>;
  clase?: string;
  estilo?: CSSProperties;
  estiloCampo?: CSSProperties;
  autoFocus?: boolean;
}) {
  return (
    <>
      {d.soloEfectivo ? null : (
        <>
          <label className={clase} style={estilo}>
            <span>Referencia de la devolución{d.enEfectivo ? ' (si la hay)' : ''}</span>
            <input
              value={d.referencia}
              placeholder="La que imprime la terminal"
              autoComplete="off"
              autoFocus={autoFocus}
              onChange={(e) => d.setReferencia(e.target.value)}
              style={estiloCampo}
            />
          </label>
          <label
            style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 16 }}
          >
            <input
              type="checkbox"
              checked={d.enEfectivo}
              onChange={(e) => d.setEnEfectivo(e.target.checked)}
              style={{ width: 24, height: 24, flex: 'none' }}
            />
            <span>La tarjeta la devolví en efectivo, del cajón</span>
          </label>
        </>
      )}
      {d.unToque ? null : d.conRed ? (
        <>
          <label className={clase} style={estilo}>
            <span>PIN de gerente</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus={autoFocus && d.soloEfectivo}
              maxLength={8}
              value={d.pin}
              onChange={(e) => d.setPin(e.target.value.replace(/\D/g, ''))}
              style={estiloCampo}
            />
          </label>
          <label className={clase} style={estilo}>
            <span>Motivo (al menos {LETRAS_MOTIVO} letras)</span>
            <input
              value={d.motivo}
              autoComplete="off"
              onChange={(e) => d.setMotivo(e.target.value)}
              style={estiloCampo}
            />
          </label>
        </>
      ) : (
        <p className="mq-nota">
          Sin conexión: se guarda en esta caja y se registra al volver la señal.
        </p>
      )}
      {d.aviso ? (
        <p role="alert" className="mq-nota">
          {d.aviso}
        </p>
      ) : null}
    </>
  );
}
