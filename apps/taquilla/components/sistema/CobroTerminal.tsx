'use client';

/**
 * Paso b) del cobro con tarjeta (maqueta aprobada el 25-12-2026): la cifra fija, «Ya cobré» o «No pasó», y sus salidas
 * cuando el registro no sube. La venta congelada vive en el aparato (`lib/cobro-terminal.ts`); esta pantalla la
 * registra con lo congelado y le avisa a la caja en qué quedó.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { checkoutConflictFrom, pendingRefundFromConflict } from '@boletera/shared';
import type { CheckoutConflict } from '@boletera/shared';
import { formatTicketAmount } from '@boletera/ui';
import { Glifo, Icono3D } from '@boletera/ui/src/sistema';
import { ESPERA_CONFIRMAR_MS } from '@/components/ConfirmarCobroDialog';
import { ApiError } from '@/lib/auth';
import {
  anotada,
  borrarCongelada,
  congelaLaCaja,
  conTope,
  conResto,
  devolucionDe,
  guardarCongelada,
  idDeDevolucion,
  leerCongelada,
  listarCongeladas,
  porReintentar,
  porSubirDevolucion,
  puedeAnotar,
  registrar,
  sinSaber,
  textoDeFalla,
  yaCobrada,
  type CobroCongelado,
  type FallaDeCobro,
  type Puertas,
  type VentaCongelada,
} from '@/lib/cobro-terminal';
import { friendlyError } from '@/lib/errors';
import { PENDING_REFUNDS_EVENT, addRefund, resolveRefund } from '@/lib/pending-refunds';
import {
  fetchReceipt,
  getCashierId,
  posCheckout,
  printReceipt,
  releasePosHolds,
  renovarPosHold,
  saveLastReceipt,
  type PosReceipt,
} from '@/lib/pos';
import { conflictoDeRespuesta } from '@/lib/sale-attempt';
import {
  CONGELADAS_EVENT,
  dejarAlGerente,
  marcarDevuelta,
  refrescarCandados,
  soltar,
  soltarTodosSinLocks,
  subirDevolucion,
  tomar,
  type ResultadoDeDevolver,
} from '@/lib/terminal-aparato';
import { anotarVenta } from '@/lib/venta-de-caja';
import { Partes, Pasos, type Caja } from './comunes';
import { ConfirmarSinBoleto } from './ConfirmarSinBoleto';
import { CamposDeDevolucion, useDevolucion } from './devolver';
import type { ModeloVenta, RespuestaDeVenta } from './modelo';
import './cobro-terminal.scss';

function quitar(id: string) {
  borrarCongelada(localStorage, id);
  soltar(id);
}

class SinCompletar extends Error {
  constructor(public conflicto: CheckoutConflict) {
    super('La venta no se completó.');
  }
}

function leerError(e: unknown): FallaDeCobro {
  if (e instanceof SinCompletar) return { conflicto: e.conflicto, mensaje: e.message };
  if (e instanceof ApiError) {
    return {
      status: e.status,
      code: (e.body as { code?: string } | null | undefined)?.code,
      conflicto: checkoutConflictFrom(e.status, e.body),
      mensaje: e.message,
      texto: textoDeFalla(e.status, e.message, friendlyError(e, 'No se pudo registrar la venta.')),
    };
  }
  return {
    mensaje: e instanceof Error ? e.message : '',
    texto: friendlyError(e, 'No hubo respuesta.'),
  };
}

type DatosDeCobro = Parameters<typeof posCheckout>[0];

function puertas(): Puertas<RespuestaDeVenta> {
  return {
    anotar: (v, senal) => anotarVenta(v, senal),
    cobrar: async (cobro: CobroCongelado, senal: AbortSignal) => {
      const r = await posCheckout(cobro as unknown as DatosDeCobro, { signal: senal });
      const sin = conflictoDeRespuesta(r);
      if (sin) throw new SinCompletar(sin);
      return r;
    },
    soltar: (holdIds) => releasePosHolds(holdIds),
    falla: leerError,
    cajero: () => getCashierId(),
    conRed: () => navigator.onLine,
    guardar: (x) => guardarCongelada(localStorage, x),
  };
}

export type Terminal = ReturnType<typeof useTerminal>;

/** La venta congelada de la caja y las que quedaron anotadas, con lo que se puede hacer con cada una. */
export function useTerminal(m: ModeloVenta) {
  const activa = m.terminal.congelada;
  const [guardadas, setGuardadas] = useState<VentaCongelada[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [registrada, setRegistrada] = useState<PosReceipt | null>(null);
  const [sinGuardar, setSinGuardar] = useState(false);
  const enCamino = useRef(new Set<string>());
  const caja = useRef(m.terminal);
  caja.current = m.terminal;

  const releer = useCallback(() => setGuardadas(listarCongeladas(localStorage)), []);

  /** `deFondo`: una anotada que se reintenta mientras la caja atiende otra venta. */
  const enviar = useCallback(
    async (v: VentaCongelada, deFondo = false) => {
      if (enCamino.current.has(v.id)) return;
      // Manda lo guardado: otra pestaña o «Marcar devuelto» pudieron cambiarla.
      if (listarCongeladas(localStorage).find((x) => x.id === v.id)?.estado !== v.estado) {
        releer();
        return;
      }
      enCamino.current.add(v.id);
      if (!deFondo) setEnviando(true);
      let sigue = false;
      try {
        const r = await registrar(v, puertas());
        if (r.kind === 'VENDIDA') {
          quitar(v.id);
          if (!deFondo) {
            caja.current.alVender(r.v, r.respuesta);
            return;
          }
          const recibo = await conTope((senal) =>
            fetchReceipt(r.respuesta.orderId, r.v.cobro.terminalId, senal)
          ).catch(() => null);
          if (recibo) {
            saveLastReceipt(recibo);
            setRegistrada(recibo);
          }
          setAbierta((id) => (id === v.id ? null : id));
          window.dispatchEvent(new Event('bt-shift-refresh'));
        } else if (r.kind === 'DEVOLUCION') {
          // La venta se queda guardada y se devuelve desde ella: la salida del cajón, o la referencia con la que se
          // anuló la tarjeta, quedan anotadas en el servidor. Sin eso el corte la seguiría dando por devolver.
          const sinSalida: VentaCongelada = { ...r.v, estado: 'SIN_BOLETO', conocida: true };
          const porDevolver =
            r.refundAmount < r.v.total ? conResto(sinSalida, r.refundAmount) : sinSalida;
          if (guardarCongelada(localStorage, porDevolver)) {
            addRefund(devolucionDe(porDevolver, new Date().toISOString()));
            if (!deFondo) setAbierta(v.id);
          } else {
            quitar(v.id);
            addRefund(
              pendingRefundFromConflict(
                {
                  kind: 'REFUND_REQUIRED',
                  publicId: r.publicId,
                  refundAmount: r.refundAmount,
                  currency: v.moneda,
                  paymentMethod: v.forma === 'MIXED' ? 'CASH' : 'CARD',
                  reason: null,
                  message: null,
                },
                v.forma,
                v.tarjeta,
                new Date().toISOString()
              )
            );
          }
          if (!deFondo) caja.current.alSoltar();
        } else if (r.kind === 'DEVUELTA') {
          // El servidor ya la tenía devuelta (otro aparato o el panel).
          resolveRefund(idDeDevolucion(r.v));
          if (!deFondo) caja.current.alSoltar();
        } else if (r.kind === 'SIN_BOLETO') {
          addRefund(devolucionDe(r.v, new Date().toISOString()));
          if (!deFondo) {
            setAbierta(r.v.id);
            caja.current.alSoltar();
          }
        } else if (!deFondo) {
          sigue = true;
          caja.current.alSubir(r.v);
        }
      } finally {
        enCamino.current.delete(v.id);
        // La que se sigue viendo conserva su candado; las demás lo sueltan.
        if (!sigue) soltar(v.id);
        if (!deFondo) setEnviando(false);
        releer();
      }
    },
    [releer]
  );

  // Al entrar y cada vez que la caja queda libre: se pregunta por la siguiente que quedó esperando.
  useEffect(() => {
    releer();
    if (activa) {
      void tomar(activa.id);
      return;
    }
    void (async () => {
      for (const v of listarCongeladas(localStorage)) {
        if (!congelaLaCaja(v) || !(await tomar(v.id))) continue;
        if (caja.current.congelada) {
          soltar(v.id);
          return;
        }
        caja.current.alRecuperar({ ...v, recuperada: true });
        if (v.estado === 'COBRADA') void enviar(v);
        return;
      }
    })();
  }, [activa, releer, enviar]);

  // Las anotadas se registran solas al volver la señal, con la misma venta; lo devuelto sin señal se sube.
  useEffect(() => {
    const correr = () => {
      refrescarCandados();
      if (!navigator.onLine) return;
      const lista = listarCongeladas(localStorage);
      for (const v of porReintentar(lista)) {
        void tomar(v.id).then((mia) => (mia ? enviar(v, true) : undefined));
      }
      for (const v of porSubirDevolucion(lista)) void subirDevolucion(v).then(releer);
    };
    correr();
    window.addEventListener('online', correr);
    window.addEventListener('pagehide', soltarTodosSinLocks);
    // Lo que se haga desde «Devuelve $X» se ve aquí al momento.
    window.addEventListener(CONGELADAS_EVENT, releer);
    window.addEventListener(PENDING_REFUNDS_EVENT, releer);
    const cada = window.setInterval(correr, 30_000);
    return () => {
      window.removeEventListener('online', correr);
      window.removeEventListener('pagehide', soltarTodosSinLocks);
      window.removeEventListener(CONGELADAS_EVENT, releer);
      window.removeEventListener(PENDING_REFUNDS_EVENT, releer);
      window.clearInterval(cada);
    };
  }, [enviar, releer]);

  const pantalla =
    activa ?? guardadas.find((v) => v.id === abierta && v.estado !== 'DEVUELTA') ?? null;
  const porRegistrar = guardadas.filter((v) => v.estado === 'PENDIENTE');
  const porDevolver = guardadas.filter((v) => v.estado === 'SIN_BOLETO');

  return {
    pantalla,
    enviando,
    sinGuardar,
    porRegistrar: porRegistrar.length,
    porDevolver: porDevolver.length,
    releer,
    verPorRegistrar: () => setAbierta(porRegistrar[0]?.id ?? null),
    verPorDevolver: () => setAbierta(porDevolver[0]?.id ?? null),
    registrada,
    imprimirRegistrada: () => {
      if (registrada) void printReceipt(registrada);
      setRegistrada(null);
    },
    yaCobre: () => {
      if (!activa || activa.estado !== 'EN_TERMINAL') return;
      const v = { ...yaCobrada(activa), recuperada: false };
      // Se guarda y se vuelve a leer antes de enviar: si se cierra la pestaña, al volver ya consta que se cobró.
      // Si no se puede guardar, no se envía y se dice.
      if (
        !guardarCongelada(localStorage, v) ||
        leerCongelada(localStorage, v.id)?.estado !== 'COBRADA'
      ) {
        setSinGuardar(true);
        return;
      }
      setSinGuardar(false);
      caja.current.alEnviar(v);
      void enviar(v);
    },
    noPaso: () => {
      if (!activa || activa.estado !== 'EN_TERMINAL') return;
      quitar(activa.id);
      setSinGuardar(false);
      caja.current.alNoPasar();
      releer();
    },
    reintentar: (v: VentaCongelada) => void enviar(v, v.id !== activa?.id),
    /** `false` = falta la referencia o el motivo, o no se pudo guardar en el equipo. */
    anotar: (referencia: string, motivo: string) => {
      if (!activa) return false;
      // Sobre lo guardado: ahí consta si algún envío quedó sin respuesta.
      const v = anotada(leerCongelada(localStorage, activa.id) ?? activa, referencia, motivo);
      if (!v || !guardarCongelada(localStorage, v)) return false;
      setAbierta(v.id);
      soltar(v.id);
      caja.current.alAnotar();
      releer();
      // Un último aliento al apartado mientras vuelve la señal; sin red, corre el reloj que ya tenía.
      const holds = v.cobro.holdIds;
      if (holds?.length) {
        void renovarPosHold(holds, v.cobro.sessionId, true).then((r) => {
          if (r.tipo !== 'VIVO') return;
          const vivo = listarCongeladas(localStorage).find((x) => x.id === v.id);
          if (vivo) guardarCongelada(localStorage, { ...vivo, holdExpiraEn: r.vence });
          releer();
        });
      }
      return true;
    },
    cerrar: () => setAbierta(null),
    /** «Lo resuelve el gerente»: sigue por devolver y avisada, sin tapar la caja. */
    dejarAlGerente: (v: VentaCongelada) => {
      dejarAlGerente(idDeDevolucion(v));
      setAbierta(null);
      releer();
    },
    marcarDevuelto: async (
      v: VentaCongelada,
      referencia: string,
      gerente?: { pin: string; motivo: string },
      enEfectivo?: boolean
    ): Promise<ResultadoDeDevolver> => {
      if (enCamino.current.has(v.id)) {
        return { tipo: 'AVISO', texto: 'La venta se está enviando: espera un momento.' };
      }
      const r = await marcarDevuelta(v, referencia, gerente, enEfectivo);
      if (r.tipo === 'ANOTADA') setAbierta(null);
      releer();
      return r;
    },
  };
}

const HORA = new Intl.DateTimeFormat('es-MX', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function useReloj(hasta?: number): string {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!hasta) return undefined;
    setAhora(Date.now());
    const cada = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(cada);
  }, [hasta]);
  const quedan = hasta ? Math.floor((hasta - ahora) / 1000) : 0;
  if (quedan <= 0) return '';
  return `${Math.floor(quedan / 60)}:${String(quedan % 60).padStart(2, '0')}`;
}

export function CobroTerminal({ t, m, caja }: { t: Terminal; m: ModeloVenta; caja: Caja }) {
  const v = t.pantalla!;
  const [anotando, setAnotando] = useState(false);
  const [referencia, setReferencia] = useState('');
  const [motivo, setMotivo] = useState('');
  const devolucion = useDevolucion(v.forma === 'CASH', v.estado !== 'PENDIENTE');
  const reiniciarDevolucion = devolucion.reiniciar;
  const [marcando, setMarcando] = useState(false);
  const activa = m.terminal.congelada?.id === v.id;
  const paso =
    v.estado === 'EN_TERMINAL'
      ? 'cobra'
      : v.estado === 'COBRADA'
        ? t.enviando
          ? 'registrando'
          : 'nosubio'
        : v.estado === 'PENDIENTE'
          ? 'pendiente'
          : 'sinboleto';
  const reloj = useReloj(paso === 'pendiente' || paso === 'sinboleto' ? 0 : v.holdExpiraEn);
  const hasta = v.holdExpiraEn && v.holdExpiraEn > Date.now() ? HORA.format(v.holdExpiraEn) : '';

  // El doble toque que confirmó el total no puede contestar por la terminal: cuenta desde que se ve la cifra.
  const vistoRef = useRef(0);
  useLayoutEffect(() => {
    vistoRef.current = Date.now();
    setAnotando(false);
    setReferencia('');
    setMotivo('');
    reiniciarDevolucion();
    setMarcando(false);
  }, [v.id, v.estado, reiniciarDevolucion]);
  const yaSeLeyo = () => Date.now() - vistoRef.current >= ESPERA_CONFIRMAR_MS;

  // Los atajos de la venta no corren aquí: un Enter suelto no puede cobrar ni soltar nada.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') setAnotando(false);
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, []);

  const mixto = v.forma === 'MIXED';
  const cifra = (
    <p className="mq-cifra">{formatTicketAmount(v.forma === 'CASH' ? v.total : v.tarjeta)}</p>
  );
  const sello = (tono: 'warn' | 'mal', glifo: 'wifi-slash' | 'clock' | 'x') => (
    <span className={`mq-sello ${tono}`}>
      <Glifo nombre={glifo} peso="bold" tam={32} />
    </span>
  );
  const boton = (texto: string, onClick: () => void, extra = 'pri', apagado = false) => (
    <button type="button" className={`btn ${extra} final`} disabled={apagado} onClick={onClick}>
      {texto}
    </button>
  );

  const marcar = () =>
    void devolucion.confirmar((ref, gerente, efe) => t.marcarDevuelto(v, ref, gerente, efe));

  let cuerpo: ReactNode;
  if (paso === 'cobra' || paso === 'registrando') {
    const registrando = paso === 'registrando';
    cuerpo = (
      <>
        <Icono3D id={mixto ? 'mixto' : 'tarjeta'} tam={64} />
        <p className="mq-rotulo" role="status">
          {registrando
            ? 'Registrando la venta…'
            : v.recuperada
              ? '¿Se aprobó el cobro?'
              : 'Cobra en la terminal'}
        </p>
        {cifra}
        <p className="mq-nota">
          {registrando ? (
            'Cobrado en la terminal. No vuelvas a cobrar.'
          ) : v.recuperada ? (
            'La venta quedó abierta. Revisa la terminal antes de responder.'
          ) : mixto && v.efectivo ? (
            <>
              Con tarjeta. En efectivo recibiste <b>{formatTicketAmount(v.efectivo.recibido)}</b> de
              un total de <b>{formatTicketAmount(v.total)}</b>.
            </>
          ) : (
            'Total confirmado. Teclea esta cifra en la terminal.'
          )}
        </p>
        {t.sinGuardar && !registrando ? (
          <p className="mq-nota" role="alert">
            <b>No se pudo guardar en este equipo y no se envió.</b> No cierres esta pantalla: libera
            espacio y toca «Ya cobré» otra vez.
          </p>
        ) : null}
        <div className="mq-botones">
          {boton(
            registrando ? 'Registrando…' : 'Ya cobré',
            () => yaSeLeyo() && t.yaCobre(),
            'pri',
            registrando
          )}
          {registrando ? null : boton('No pasó', () => yaSeLeyo() && t.noPaso(), 'mq-sec')}
        </div>
      </>
    );
  } else if (paso === 'nosubio') {
    cuerpo = (
      <>
        {sello('warn', 'wifi-slash')}
        <p className="mq-rotulo" role="alert">
          Cobrado en la terminal, sin registrar
        </p>
        {cifra}
        <p className="mq-nota">
          No entregues boletos todavía. <b>No pudimos registrar la venta.</b> No vuelvas a cobrar.
        </p>
        {v.fallo ? <p className="mq-nota">{v.fallo}</p> : null}
        <div className="mq-botones">
          {boton('Reintentar el registro', () => yaSeLeyo() && t.reintentar(v))}
          {puedeAnotar(v, !m.sinRed)
            ? boton('Anotar para el gerente y seguir', () => setAnotando(true), 'mq-sec')
            : null}
        </div>
      </>
    );
  } else if (paso === 'pendiente') {
    cuerpo = (
      <>
        {sello('warn', 'clock')}
        <p className="mq-rotulo" role="status">
          Pendiente de registrar
        </p>
        {cifra}
        <p className="mq-nota">
          {v.referencia
            ? `Referencia de terminal ${v.referencia}.`
            : `Sin referencia: ${v.motivo}.`}{' '}
          <b>El cliente todavía no tiene boletos:</b> salen cuando la venta quede registrada.
        </p>
        <ul className="mq-lista">
          <li>Cuando vuelva la señal se registra sola, con la misma venta.</li>
          {hasta ? <li>Los lugares siguen apartados hasta las {hasta}.</li> : null}
          <li>
            Queda anotado en esta caja. Para cerrar el corte, resuélvelo o usa el PIN de gerente.
          </li>
        </ul>
        {v.fallo ? <p className="mq-nota">{v.fallo}</p> : null}
        {marcando && sinSaber(v) ? (
          <>
            <ConfirmarSinBoleto
              key={v.id}
              venta={v}
              claseBoton="btn pri final"
              onCambio={t.releer}
            />
            <div className="mq-botones">{boton('Volver', () => setMarcando(false), 'mq-sec')}</div>
          </>
        ) : marcando ? (
          <>
            <p className="mq-nota">
              Antes de devolver, búscala en Buscar: si ya tiene boletos, no se devuelve.
            </p>
            <CamposDeDevolucion d={devolucion} clase="campo mq-campo" autoFocus />
            <div className="mq-botones">
              {boton('Registrar devolución', marcar, 'pri', !devolucion.listo)}
              {boton('Volver', () => setMarcando(false), 'mq-sec')}
            </div>
          </>
        ) : (
          <div className="mq-botones">
            {boton('Siguiente venta', t.cerrar)}
            {boton('Reintentar ahora', () => t.reintentar(v), 'mq-sec')}
            {boton('Registrar devolución', () => setMarcando(true), 'mq-sec')}
          </div>
        )}
      </>
    );
  } else {
    cuerpo = (
      <>
        {sello('mal', 'x')}
        <p className="mq-rotulo" role="alert">
          Cobrado sin boleto: por devolver
        </p>
        {cifra}
        <p className="mq-nota">
          {v.fallo}{' '}
          {sinSaber(v)
            ? 'No devuelvas todavía.'
            : v.forma === 'CASH'
              ? 'Devuelve el efectivo del cajón y registra la devolución.'
              : `Devuelve en la terminal${v.referencia ? ` (ref. ${v.referencia})` : ''} y registra la devolución.`}
          {mixto && v.efectivo ? (
            <>
              {' '}
              También <b>{formatTicketAmount(v.efectivo.importe)}</b> en efectivo.
            </>
          ) : null}
        </p>
        {sinSaber(v) ? (
          <ConfirmarSinBoleto key={v.id} venta={v} claseBoton="btn pri final" onCambio={t.releer} />
        ) : (
          <CamposDeDevolucion d={devolucion} clase="campo mq-campo" />
        )}
        <div className="mq-botones">
          {sinSaber(v)
            ? null
            : boton(
                devolucion.unToque
                  ? `Ya devolví ${formatTicketAmount(v.total)}`
                  : 'Registrar devolución',
                marcar,
                'pri',
                !devolucion.listo
              )}
          {boton('Lo resuelve el gerente', () => t.dejarAlGerente(v), 'mq-sec')}
        </div>
      </>
    );
  }

  const d = v.desglose;
  return (
    <>
      <header className="cab cob">
        <button
          type="button"
          className="circ"
          aria-label="Volver a la venta"
          disabled={activa}
          onClick={t.cerrar}
        >
          <Glifo nombre="caret-left" peso="bold" />
        </button>
        <h1>Cobrar</h1>
        <Pasos paso={3} />
        <div className="acc">
          {paso === 'pendiente' && t.porRegistrar ? (
            <span className="pill warn">{t.porRegistrar} por registrar</span>
          ) : null}
          {reloj ? (
            <span className="pill warn" role="timer">
              <Glifo nombre="clock-countdown" peso="bold" tam={16} />
              Apartado {reloj}
            </span>
          ) : null}
          {m.sinRed ? (
            <span className="pill bad">
              <Glifo nombre="wifi-slash" peso="bold" tam={16} />
              Sin red
            </span>
          ) : (
            <span className="pill ok">{caja.terminal || 'Caja'}</span>
          )}
        </div>
      </header>
      <section className="card franja cb">
        {v.cartel ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.cartel} alt="" width={48} height={48} />
        ) : null}
        <span className="tx">
          <span>
            <Partes de={v.evento} />
          </span>
          <b className="tt">{v.lugares}</b>
        </span>
      </section>
      <div className="cobro mq-paso">
        <section className="izq mq-terminal">{cuerpo}</section>
        <section className="card desg">
          <h2>
            {v.boletos} {v.boletos === 1 ? 'boleto' : 'boletos'}
          </h2>
          {d?.filas.length ? (
            <ul>
              {d.filas.map((f) => (
                <li className="bol" key={f.numero + f.texto}>
                  <span className="bq">{f.numero}</span>
                  <span className="tx">
                    <b className="tt">
                      <Partes de={f.texto} />
                    </b>
                    <span>{d.zona}</span>
                  </span>
                  <b>{formatTicketAmount(d.precio)}</b>
                </li>
              ))}
            </ul>
          ) : d ? (
            <p className="linea-gral">
              <span>
                {v.boletos} × {d.zona}
              </span>
              <b>{formatTicketAmount(d.precio)} c/u</b>
            </p>
          ) : null}
          <dl>
            {d?.cuentas.map((c) => (
              <div key={c.label}>
                <dt>{c.label}</dt>
                <dd>{formatTicketAmount(c.amount)}</dd>
              </div>
            ))}
            <div>
              <dt>Total</dt>
              <dd>{formatTicketAmount(v.total)}</dd>
            </div>
          </dl>
          {activa ? (
            <p className="mq-fija">
              <Glifo nombre="lock-simple" peso="fill" tam={16} />
              <span>La venta queda fija hasta que respondas.</span>
            </p>
          ) : null}
        </section>
      </div>
      {anotando ? (
        <div className="velo" onClick={() => setAnotando(false)}>
          <section
            className="card hoja-mas mq-hoja"
            role="dialog"
            aria-modal="true"
            aria-label="Anotar para el gerente"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="enc">
              <div>
                <h2>Anotar para el gerente</h2>
                <p className="sub">{formatTicketAmount(v.tarjeta)} cobrados en la terminal</p>
              </div>
              <button
                type="button"
                className="circ"
                aria-label="Cerrar"
                onClick={() => setAnotando(false)}
              >
                <Glifo nombre="x" peso="bold" tam={20} />
              </button>
            </div>
            <label className="campo mq-campo">
              <span>Referencia de la terminal</span>
              <input
                value={referencia}
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                onChange={(e) => setReferencia(e.target.value)}
              />
            </label>
            <label className="campo mq-campo">
              <span>Si no hay referencia, escribe el motivo</span>
              <input
                value={motivo}
                placeholder="Ej. la terminal no imprimió"
                autoComplete="off"
                onChange={(e) => setMotivo(e.target.value)}
              />
            </label>
            <p className="mq-nota izquierda">
              <b>El cliente no recibe boletos hasta que se registre.</b> Al volver la señal se
              intenta con la misma venta. Queda anotado en esta caja. Para cerrar el corte,
              resuélvelo o usa el PIN de gerente.
            </p>
            <div className="mq-botones">
              {boton(
                'Anotar y seguir',
                () => {
                  if (t.anotar(referencia, motivo)) setAnotando(false);
                },
                'pri',
                !referencia.trim() && !motivo.trim()
              )}
              {boton('Volver', () => setAnotando(false), 'mq-sec')}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
