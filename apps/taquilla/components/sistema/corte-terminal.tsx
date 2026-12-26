'use client';

/**
 * El corte y lo que la terminal cobró sin quedar registrado: detiene el cierre hasta resolverlo y, con el PIN de
 * gerente, sale anotado en el corte (monto, referencia y motivo). Lo del aparato se lee también con el sistema único
 * apagado: no se pierde al volver a la caja de antes. Con él encendido se suma lo que el servidor tiene sin cerrar del
 * turno. Sin nada guardado, el corte es el de siempre.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  conTope,
  devueltasDeCorte,
  leerCongeladas,
  pendientesDelCorte,
  porSubirDevolucion,
  textoDeCorte,
  type FilaDelServidor,
  type VentaCongelada,
} from '@/lib/cobro-terminal';
import { money } from '@/lib/cash';
import { leerIntentoDelAparato } from '@/lib/intento-store';
import { getSessionId } from '@/lib/pos';
import { CONGELADAS_EVENT, registrarDevolucion, subirDevolucion } from '@/lib/terminal-aparato';
import { ventasDelTurno } from '@/lib/venta-de-caja';
import styles from '@/app/corte/corte.module.scss';

export function useCobrosDeTerminal(conServidor: boolean, enCola: readonly string[]) {
  const [todas, setTodas] = useState<VentaCongelada[] | null>([]);
  const [filas, setFilas] = useState<FilaDelServidor[]>([]);
  const ultimas = useRef<FilaDelServidor[]>([]);
  const cola = useRef(enCola);
  cola.current = enCola;
  /** `null` = el aparato no se pudo leer: el corte se trata como «sin leer». */
  const releer = useCallback(() => {
    let actual: VentaCongelada[] | null;
    try {
      actual = leerCongeladas(localStorage);
    } catch {
      actual = null;
    }
    // Sin cambios no se vuelve a pintar el corte.
    setTodas((antes) => (JSON.stringify(antes) === JSON.stringify(actual) ? antes : actual));
    return actual;
  }, []);
  useEffect(() => {
    releer();
    window.addEventListener('storage', releer);
    window.addEventListener('focus', releer);
    window.addEventListener(CONGELADAS_EVENT, releer);
    const cada = window.setInterval(releer, 5000);
    return () => {
      window.removeEventListener('storage', releer);
      window.removeEventListener('focus', releer);
      window.removeEventListener(CONGELADAS_EVENT, releer);
      window.clearInterval(cada);
    };
  }, [releer]);

  /** Sin red o sin respuesta se queda con lo último leído: lo del aparato sigue deteniendo el corte. */
  const releerServidor = useCallback(async () => {
    const turno = conServidor ? getSessionId() : null;
    if (!turno || !navigator.onLine) return ultimas.current;
    try {
      // Antes, las devoluciones que quedaron solo en el aparato: así no detienen el corte.
      await Promise.all(porSubirDevolucion(releer() ?? []).map(subirDevolucion));
      const { ventas } = await conTope(() => ventasDelTurno(turno));
      ultimas.current = ventas;
      setFilas(ventas);
    } catch {
      // Se intenta en la siguiente vuelta.
    }
    return ultimas.current;
  }, [conServidor, releer]);
  useEffect(() => {
    void releerServidor();
    const otra = () => void releerServidor();
    window.addEventListener('focus', otra);
    window.addEventListener('online', otra);
    // Lo que se registre aquí sale de la lista sin esperar a la siguiente vuelta.
    window.addEventListener(CONGELADAS_EVENT, otra);
    const cada = window.setInterval(otra, 30_000);
    return () => {
      window.removeEventListener('focus', otra);
      window.removeEventListener('online', otra);
      window.removeEventListener(CONGELADAS_EVENT, otra);
      window.clearInterval(cada);
    };
  }, [releerServidor]);

  /** Lo que detiene el corte y lo devuelto que solo se dice, con lo del aparato y lo del servidor juntos. */
  const separar = useCallback(
    (locales: VentaCongelada[], delServidor: FilaDelServidor[]) => {
      const lista = pendientesDelCorte(locales, delServidor, cola.current);
      const detienen = new Set(lista.map((v) => v.id));
      return { lista, devueltas: devueltasDeCorte(locales).filter((v) => !detienen.has(v.id)) };
    },
    []
  );
  return {
    ...separar(todas ?? [], filas),
    sinCobro: filas.filter((f) => f.sinCobro),
    ilegible: todas === null,
    releer,
    releerServidor,
    separar,
  };
}

/** El «cobro sin cerrar» del aparato es una de estas ventas: con ellas el gerente sí puede cerrar. */
export function esDeLaTerminal(lista: VentaCongelada[]): boolean {
  const intento = leerIntentoDelAparato();
  return Boolean(intento && lista.some((v) => v.cobro.clientSaleId === intento.clientSaleId));
}

export const lineaDeDevuelta = (v: VentaCongelada): string => {
  const ref = v.referenciaDevolucion ? ` · ref. ${v.referenciaDevolucion}` : '';
  if (v.tarjetaEnEfectivo || v.forma === 'CASH') {
    return `Devuelto en efectivo del cajón: ${money(v.total)}${ref}`;
  }
  const efectivo = v.efectivo?.importe ? ` y ${money(v.efectivo.importe)} en efectivo` : '';
  return `Devuelto en terminal: ${money(v.tarjeta)}${efectivo}${ref}`;
};

const CAMPO = { display: 'grid', gap: 4, fontSize: 16, flex: '1 1 200px' } as const;
const CAJA_DE_TEXTO = {
  minHeight: 48,
  padding: '0 12px',
  fontSize: 16,
  borderRadius: 12,
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
} as const;

/** El dinero ya salió y falta registrarlo: el gerente pone su PIN y un motivo. */
function RegistrarDevuelta({ venta }: { venta: VentaCongelada }) {
  const [abierta, setAbierta] = useState(false);
  const [pin, setPin] = useState('');
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const listo = pin.length >= 4 && motivo.trim().length >= 8 && !enviando;

  if (!abierta) {
    return (
      <div className={styles.bloqueoAcciones}>
        <button type="button" onClick={() => setAbierta(true)}>
          Registrar devolución
        </button>
      </div>
    );
  }
  return (
    <form
      className={styles.bloqueoAcciones}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!listo) return;
        if (!navigator.onLine) {
          setAviso('Sin conexión: se registra al volver la señal.');
          return;
        }
        setEnviando(true);
        const r = await registrarDevolucion(venta, { pin, motivo: motivo.trim() });
        setPin('');
        setEnviando(false);
        setAviso(r.tipo === 'ANOTADA' ? '' : (r.texto ?? 'No se pudo registrar.'));
      }}
    >
      <label style={CAMPO}>
        <span>PIN de gerente</span>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          style={CAJA_DE_TEXTO}
        />
      </label>
      <label style={CAMPO}>
        <span>Motivo (al menos 8 letras)</span>
        <input
          value={motivo}
          autoComplete="off"
          onChange={(e) => setMotivo(e.target.value)}
          style={CAJA_DE_TEXTO}
        />
      </label>
      <button type="submit" disabled={!listo}>
        Registrar devolución
      </button>
      {aviso ? <p role="alert">{aviso}</p> : null}
    </form>
  );
}

export function CobrosDeCorte({
  lista,
  devueltas,
  sinCobro,
  conVenta,
}: {
  lista: VentaCongelada[];
  devueltas: VentaCongelada[];
  sinCobro: FilaDelServidor[];
  conVenta: boolean;
}) {
  return (
    <section className={styles.bloqueo} aria-label="Cobros de terminal">
      {lista.map((v) => (
        <div key={v.id}>
          <p>
            <b>{v.porConfirmar ? 'Monto por confirmar' : money(v.total)}</b> · {v.lugares} ·{' '}
            {textoDeCorte(v)}
          </p>
          {v.yaDevuelta ? <RegistrarDevuelta venta={v} /> : null}
        </div>
      ))}
      {devueltas.map((v) => (
        <p key={v.id}>
          {lineaDeDevuelta(v)} · {v.lugares}
        </p>
      ))}
      {sinCobro.map((f) => (
        <p key={f.clientSaleId}>
          Sin cobro · venta de las{' '}
          {new Date(f.creada).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
        </p>
      ))}
      {conVenta && lista.length ? (
        <div className={styles.bloqueoAcciones}>
          <Link href="/venta">Resolver en Venta</Link>
        </div>
      ) : null}
    </section>
  );
}
