'use client';

import { friendlyError } from '@/lib/errors';
import { formatDateTime } from '@boletera/ui';
import { formatTime as uiTime } from '@boletera/ui';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  NamedStatus,
  SegmentedControl,
  TicketButton,
  formatTicketAmount,
} from '@boletera/ui';
import {
  clearTaquillaSession,
  getOrgName,
  getTaquillaToken,
  getTaquillaUser,
  getTerminalLabel,
} from '@/lib/auth';
import { PosShell } from '@/components/PosShell';
import { ReasonNote } from '@/components/ReasonNote';
import { VentasDelTurno } from '@/components/VentasDelTurno';
import { useModulos } from '@/lib/modulos';
import { ManagerPinDialog } from '@/components/ManagerPinDialog';
import { PorRevisar, useVentasEnCola } from '@/components/PorRevisar';
import { listQueue, markSupervisorClosed } from '@/lib/offline-queue';
import {
  bloqueoDeCierre,
  efectivoSinRegistrar,
  pendientesDeCierre,
  textosDeBloqueo,
} from '@/lib/queue-review';
import { borrarIntentoDelAparato, leerIntentoDelAparato } from '@/lib/intento-store';
import {
  CobrosDeCorte,
  esDeLaTerminal,
  lineaDeDevuelta,
  useCobrosDeTerminal,
} from '@/components/sistema/corte-terminal';
import {
  avisoDeTerminal,
  cierreConTerminal,
  efectivoDeTerminal,
  idDeDevolucion,
  trasElCorte,
  type VentaCongelada,
} from '@/lib/cobro-terminal';
import { resolveRefund } from '@/lib/pending-refunds';
import { intentoComprometido, montosPorDevolver } from '@/lib/sale-attempt';
import type { Hotkey } from '@/lib/hotkeys';
import {
  MXN_DENOMINATIONS,
  billLabel,
  countedTotal,
  money,
  round2,
  type DenominationCount,
} from '@/lib/cash';
import {
  addCashDrop,
  endSession,
  fetchSessionSummary,
  getCashierId,
  getSessionId,
  handoffShift,
  listZReports,
  preserveHandoffSession,
  resolveOrgId,
  type SessionSummary,
  type ZReport,
} from '@/lib/pos';
import { buildEscPosReceipt, printEscPos, printViaSerial } from '@/lib/thermal';
import styles from './corte.module.scss';
import { botonOro } from '@/components/v5/PaginaV5';
import { IconTile, type GlyphName, type Tone } from '@/components/Glyph';
import type { CSSProperties } from 'react';

/** Cada forma de pago con su icono y color, igual que en la venta. */
const METHOD_LOOK: Record<string, { glyph: GlyphName; tone: Tone }> = {
  CASH: { glyph: 'cash', tone: 'green' },
  CARD: { glyph: 'card', tone: 'blue' },
  MIXED: { glyph: 'mixed', tone: 'violet' },
  COMP: { glyph: 'gift', tone: 'gold' },
  OTHER: { glyph: 'ticket', tone: 'slate' },
};

/** `billLabel` ya rotula la moneda de 50 centavos como «50¢». */
const denomLabel = billLabel;

type Prompt = null | 'DROP' | 'CLOSE' | 'HANDOFF' | 'PENDIENTES' | 'SIN_ASENTAR';

/** Letras mínimas del motivo (el API pide las mismas). */
const LETRAS_MOTIVO = 8;
const SIN_LEER = 'No se pudieron leer las ventas guardadas en esta caja. Recarga antes de cerrar.';

const SISTEMA = process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1';
/** Sistema único: con el interruptor apagado (lo normal) ni su código ni su CSS viajan. */
const CorteSistema =
  process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1'
    ? lazy(() => import('@/components/sistema/Corte').then((m) => ({ default: m.Corte })))
    : null;

/** Por qué no se puede cerrar ni entregar el turno ahora; null si se puede. */
async function loQueImpideCerrar(): Promise<string | null> {
  const filas = await listQueue().catch(() => null);
  if (!filas) return SIN_LEER;
  return textosDeBloqueo(bloqueoDeCierre(filas, Date.now(), getCashierId()))[0] ?? null;
}

function readMoney(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? round2(n) : null;
}

/** Nombre de caja legible: las terminales viejas se guardaron con el agente del navegador. */
function terminalDisplay(name: unknown, cashierId: unknown): string {
  const raw = typeof name === 'string' ? name.trim() : '';
  if (raw && !/^POS-Mozilla/i.test(raw)) return raw;
  if (raw) return 'Caja 1';
  return typeof cashierId === 'string' && cashierId ? cashierId : '—';
}

export default function CortePage() {
  const router = useRouter();
  const [report, setReport] = useState<SessionSummary | null>(null);
  // Hasta que responde el turno no se sabe si hay uno abierto: se reserva el lugar en vez de enseñar el vacío.
  const [cargado, setCargado] = useState(false);
  const [counts, setCounts] = useState<DenominationCount>({});
  const [manualCounted, setManualCounted] = useState('');
  const [countTouched, setCountTouched] = useState(false);
  const [useDenominations, setUseDenominations] = useState(true);
  const [dropAmount, setDropAmount] = useState('');
  const [dropNote, setDropNote] = useState('');
  const [handoffCashier, setHandoffCashier] = useState('');
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [loading, setLoading] = useState(false);
  /**
   * Un cobro sin cerrar en esta caja (sin respuesta o con la terminal ya cobrada, 24-12-2026): el turno no cierra ni se
   * entrega hasta repetirlo o revisarlo con supervisor; si no, el corte saldría sin ese dinero.
   */
  const [cobroSinCerrar, setCobroSinCerrar] = useState<{ cash: number; card: number } | null>(null);
  const revisarCobroSinCerrar = useCallback(() => {
    const i = leerIntentoDelAparato();
    const pendiente = intentoComprometido(i) ? montosPorDevolver(i) : null;
    setCobroSinCerrar(pendiente);
    return pendiente;
  }, []);
  useEffect(() => {
    revisarCobroSinCerrar();
    window.addEventListener('storage', revisarCobroSinCerrar);
    window.addEventListener('focus', revisarCobroSinCerrar);
    return () => {
      window.removeEventListener('storage', revisarCobroSinCerrar);
      window.removeEventListener('focus', revisarCobroSinCerrar);
    };
  }, [revisarCobroSinCerrar]);
  const [closed, setClosed] = useState(false);
  const [handoffDone, setHandoffDone] = useState(false);
  const [closedReport, setClosedReport] = useState<Record<string, unknown> | null>(null);
  const [zReports, setZReports] = useState<ZReport[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  // Ventas sin red de esta caja: con alguna sin registrar el corte no cierra sin gerente y motivo (25-12-2026).
  const { ventas: enCola, error: colaIlegible } = useVentasEnCola();
  // Lo cobrado en la terminal sin registrar (el aparato, también con el sistema único apagado; y el servidor).
  const deTerminal = useCobrosDeTerminal(
    SISTEMA,
    (enCola ?? []).map((v) => v.id)
  );
  const [motivo, setMotivo] = useState('');
  const [sinAsentar, setSinAsentar] = useState('');
  const [sinRed, setSinRed] = useState(false);
  useEffect(() => {
    const ver = () => setSinRed(!navigator.onLine);
    ver();
    window.addEventListener('online', ver);
    window.addEventListener('offline', ver);
    return () => {
      window.removeEventListener('online', ver);
      window.removeEventListener('offline', ver);
    };
  }, []);

  // Se lee de localStorage tras hidratar: en el servidor no existe y el texto
  // del encabezado no coincidiría con el del cliente.
  const [cashierName, setCashierName] = useState('');
  const [cajeroId, setCajeroId] = useState('');
  // Quien vende pero no busca órdenes (el gerente) anula y cambia desde aquí las ventas de su turno.
  const [rol, setRol] = useState<string | null>(null);
  const modulos = useModulos(rol);
  const anulaAqui = Boolean(
    modulos?.includes('taquilla.vender') && !modulos.includes('taquilla.entregar')
  );
  useEffect(() => {
    setCajeroId(getCashierId());
    const user = getTaquillaUser();
    setRol(user?.role ?? null);
    setCashierName(
      user
        ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email
        : getCashierId()
    );
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 4500);
  }, []);

  useEffect(() => {
    if (!getTaquillaToken()) router.replace('/login');
  }, [router]);

  const refresh = useCallback(() => {
    const sessionId = getSessionId();
    if (!sessionId) {
      setCargado(true);
      return;
    }
    fetchSessionSummary(sessionId)
      .then(setReport)
      .catch((err: unknown) => showToast(friendlyError(err, 'No se pudo cargar el turno')))
      .finally(() => setCargado(true));
  }, [showToast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    listZReports(resolveOrgId())
      .then((list) => setZReports(Array.isArray(list) ? list.slice(0, 3) : []))
      .catch(() => setZReports([]));
  }, []);

  const expected = round2(report?.expectedCash ?? 0);
  const counted = useDenominations ? countedTotal(counts) : round2(Number(manualCounted) || 0);
  const countEntered = useDenominations ? countTouched : manualCounted.trim() !== '';
  const savedExpected = readMoney(closedReport?.expectedCash);
  const savedCounted = readMoney(closedReport?.closingCashCounted);
  const savedVariance = readMoney(closedReport?.variance);
  const shownExpected = closed && savedExpected != null ? savedExpected : expected;
  const shownCounted = closed && savedCounted != null ? savedCounted : counted;
  const shownVariance =
    closed && savedVariance != null ? savedVariance : round2(shownCounted - shownExpected);
  const hasCount = closed || countEntered;
  const variancePinThreshold = report?.cashVariancePinThreshold ?? 50;
  // Corte ciego (ajuste de la organización, apagado por omisión): el esperado no llega del servidor; el esperado y la
  // diferencia se ven al cerrar. Si la diferencia pide PIN, el servidor lo dice al intentar cerrar.
  const ciego = Boolean(report?.blindCount) && !closed;
  const needsPin = !ciego && hasCount && !closed && Math.abs(shownVariance) > variancePinThreshold;

  // -------------------------------------------------------------------------

  async function doDrop(pin: string) {
    const amount = round2(Number(dropAmount));
    if (!(amount > 0)) {
      showToast('Indica el importe a retirar');
      return;
    }
    setLoading(true);
    try {
      const summary = await addCashDrop(amount, dropNote.trim() || `Retiro de ${cashierName}`, pin);
      setReport(summary);
      setDropAmount('');
      setDropNote('');
      setPrompt(null);
      // Sin pistas del PIN en pantalla (antes mostraba su primer dígito).
      showToast(`Retiro de ${money(amount)} registrado y autorizado`);
    } catch (err) {
      showToast(friendlyError(err, 'No se pudo registrar el retiro'));
    } finally {
      setLoading(false);
    }
  }

  /** Marca en el aparato lo que ya salió dicho en el corte y quita su aviso. */
  function salenDelCorte(ids: string[]) {
    for (const id of trasElCorte(localStorage, ids)) resolveRefund(idDeDevolucion({ id }));
    deTerminal.releer();
  }

  const closeShift = useCallback(
    async (pin?: string, gerente?: { motivo: string }) => {
      const sessionId = getSessionId();
      if (!sessionId) {
        showToast('No hay turno abierto. Ábrelo desde el inicio de sesión.');
        return;
      }
      // Lo cobrado en la terminal sin registrar detiene el corte; con gerente sale anotado en él.
      const delServidor = await deTerminal.releerServidor();
      const terminal = deTerminal.releer();
      const { lista: deCaja, devueltas } = deTerminal.separar(terminal ?? [], delServidor);
      const sinCerrar = revisarCobroSinCerrar();
      if (sinCerrar && !(gerente && esDeLaTerminal(deCaja))) {
        setPrompt(null);
        showToast('Hay un cobro sin cerrar: resuélvelo en Venta antes de cerrar el turno.');
        return;
      }
      setLoading(true);
      try {
        const filas = await listQueue().catch(() => null);
        if (!gerente) {
          const falta =
            (await loQueImpideCerrar()) ??
            (terminal === null ? SIN_LEER : avisoDeTerminal(deCaja, money, SISTEMA));
          if (falta) {
            setPrompt(null);
            showToast(falta);
            return;
          }
        }
        // El API guarda hasta 200 por corte: las que no quepan siguen sin marcar y salen en el siguiente.
        const deCola =
          gerente && filas ? pendientesDeCierre(filas, getCashierId()).slice(0, 200) : [];
        const conTerminal = gerente
          ? cierreConTerminal(terminal && deCaja, filas ? deCola : null)
          : null;
        const pendientes = conTerminal ? conTerminal.pendientes : deCola;
        const sinLeer = Boolean(conTerminal?.sinLeer);
        const data = await endSession(
          sessionId,
          counted,
          pin,
          pendientes.length || sinLeer
            ? { pendientes, motivo: gerente!.motivo, ...(sinLeer ? { sinLeer } : {}) }
            : undefined
        );
        // Ya reportadas: siguen en la lista, pero no vuelven a detener el siguiente corte.
        if (deCola.length) {
          await markSupervisorClosed(
            deCola.map((p) => p.clientSaleId),
            getCashierId()
          );
        }
        if (gerente && deCaja.length) {
          const intento = leerIntentoDelAparato();
          if (intento && esDeLaTerminal(deCaja)) borrarIntentoDelAparato(intento.clientSaleId);
        }
        // Lo que quedó dicho en este corte ya no detiene ni avisa en el siguiente.
        salenDelCorte([...devueltas.map((v) => v.id), ...(conTerminal?.anotadas ?? [])]);
        revisarCobroSinCerrar();
        setClosedReport({ ...data, devueltas });
        setClosed(true);
        setPrompt(null);
        localStorage.removeItem('boletera_pos_session');
        // La barra deja de decir «Turno abierto» y el corte recién guardado entra en «Cortes anteriores».
        window.dispatchEvent(new Event('bt-shift-refresh'));
        listZReports(resolveOrgId())
          .then((list) => setZReports(Array.isArray(list) ? list.slice(0, 3) : []))
          .catch(() => undefined);
        printCorte({ ...(report ?? {}), ...data, devueltas });
      } catch (err) {
        // Con gerente, el error se dice dentro de su diálogo (detrás de él, el aviso no se veía).
        if (gerente) throw err;
        const body = (err as { body?: { code?: string; message?: string } } | null)?.body;
        if (!pin && body?.code === 'PIN_REQUERIDO') {
          setPrompt('CLOSE');
          return;
        }
        // Quedan devoluciones sin registrar que esta caja no tenía en su lista: lo cierra un gerente.
        if (SISTEMA && !pin && body?.code === 'PIN_GERENTE_REQUERIDO') {
          setSinAsentar(body.message ?? '');
          setPrompt('SIN_ASENTAR');
          return;
        }
        showToast(friendlyError(err, 'No se pudo cerrar el turno'));
      } finally {
        setLoading(false);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [counted, report, showToast]
  );

  async function doHandoff(pin: string) {
    if (revisarCobroSinCerrar()) {
      setPrompt(null);
      showToast('Hay un cobro sin cerrar: resuélvelo en Venta antes de entregar el turno.');
      return;
    }
    const next = handoffCashier.trim();
    if (!next) {
      showToast('Indica el correo del cajero entrante');
      return;
    }
    const delServidor = await deTerminal.releerServidor();
    const terminal = deTerminal.releer();
    const { lista: deCaja, devueltas } = deTerminal.separar(terminal ?? [], delServidor);
    const falta =
      (await loQueImpideCerrar()) ??
      (terminal === null ? SIN_LEER : avisoDeTerminal(deCaja, money, SISTEMA));
    if (falta) {
      setPrompt(null);
      showToast(falta);
      return;
    }
    setLoading(true);
    try {
      const data = await handoffShift({
        toCashierId: next,
        closingCashCounted: counted,
        openingCash: counted,
        managerPin: pin,
      });
      salenDelCorte(devueltas.map((v) => v.id));
      setClosedReport({ ...data.closed, devueltas });
      setHandoffDone(true);
      setClosed(true);
      setPrompt(null);
      printCorte({ ...(report ?? {}), ...data.closed, devueltas });
      // El turno nuevo NO puede seguir con el token del cajero saliente: todas
      // sus ventas quedarían firmadas por la persona equivocada. Se cierra la
      // sesión local y el entrante se identifica con SUS credenciales — pero
      // conservando el turno que el API acaba de abrir.
      const restore = preserveHandoffSession(data.next);
      clearTaquillaSession();
      restore();
      showToast('Turno entregado. El cajero entrante debe identificarse.');
      setTimeout(() => router.replace('/login'), 1200);
    } catch (err) {
      showToast(friendlyError(err, 'No se pudo entregar el turno'));
      setLoading(false);
    }
  }

  async function printCorte(data: Record<string, unknown>) {
    const r = data as SessionSummary & {
      pendientes?: { cuantas: number; total: number; motivo: string; sinLeer?: boolean };
      closingCashCounted?: number;
      variance?: number;
      devueltas?: VentaCongelada[];
    };
    const terminal = getTerminalLabel();
    const lines = [
      'CORTE DE CAJA',
      `Terminal: ${terminal}`,
      `Responsable: ${cashierName} (${getCashierId()})`,
      `Inicio: ${r.startTime ? formatDateTime(r.startTime) : '—'}`,
      `Fin: ${formatDateTime(r.endTime ?? Date.now())}`,
      '',
      `Transacciones: ${r.totalTransactions ?? 0}`,
      `Total ventas: ${money(Number(r.totalRevenue ?? 0))}`,
      `Fondo inicial: ${money(Number(r.openingCash ?? 0))}`,
      `Ventas efectivo: ${money(Number(r.cashSales ?? 0))}`,
      ...(Number(r.efectivoSinBoleto) > 0
        ? [`Efectivo cobrado sin boleto: ${money(Number(r.efectivoSinBoleto))}`]
        : []),
      ...(Number(r.devueltoEnCaja) > 0
        ? [`Devuelto del cajón: ${money(Number(r.devueltoEnCaja))}`]
        : []),
      ...(Number(r.devolucionesSinPin) > 0
        ? [`Devoluciones sin PIN: ${Number(r.devolucionesSinPin)}`]
        : []),
      ...(Number(r.devolucionesPorRegistrar) > 0
        ? [`Devoluciones por registrar: ${money(Number(r.devolucionesPorRegistrar))}`]
        : []),
      `Retiros: ${money(Number(r.dropsTotal ?? 0))}`,
      `Esperado en caja: ${money(Number(r.expectedCash ?? expected))}`,
      `Contado: ${money(Number(r.closingCashCounted ?? counted))}`,
      `Diferencia: ${money(Number(r.variance ?? shownVariance))}`,
      ...(r.pendientes
        ? [
            r.pendientes.sinLeer
              ? 'Ventas sin red: no se pudo leer la lista de esta caja'
              : `Ventas sin registrar: ${r.pendientes.cuantas} · ${money(r.pendientes.total)}`,
            `Motivo: ${r.pendientes.motivo}`,
          ]
        : []),
      ...(r.devueltas ?? []).map(lineaDeDevuelta),
      '',
      ...(useDenominations
        ? MXN_DENOMINATIONS.filter((d) => Number(counts[String(d)]) > 0).map(
            (d) => `${denomLabel(d)} × ${counts[String(d)]}`
          )
        : []),
      '',
      ...Object.entries(r.byMethod ?? {}).map(([m, a]) => `${m}: ${money(Number(a))}`),
    ].filter(Boolean);
    const payload = buildEscPosReceipt(lines, getOrgName());
    const serialOk = await printViaSerial(payload, false);
    if (!serialOk) printEscPos(payload);
  }

  const hotkeys = useMemo<Hotkey[]>(
    () => [
      { keys: 'F9', label: 'Retiro (PIN)', whileTyping: true, run: () => setPrompt('DROP') },
      {
        keys: 'F10',
        label: 'Traspaso (PIN)',
        whileTyping: true,
        run: () => {
          if (!countEntered) {
            showToast('Cuenta el efectivo antes de entregar el turno');
            return;
          }
          setPrompt('HANDOFF');
        },
      },
      {
        keys: 'F12',
        label: 'Cerrar turno',
        whileTyping: true,
        run: () => {
          if (closed) return;
          if (!countEntered) {
            showToast('Cuenta el efectivo antes de cerrar el corte');
            return;
          }
          if (needsPin) setPrompt('CLOSE');
          else void closeShift();
        },
      },
      {
        keys: 'Esc',
        label: 'Inicio',
        whileTyping: true,
        match: (e) => e.key === 'Escape',
        run: () => router.push('/'),
      },
    ],
    [closed, countEntered, needsPin, closeShift, router, showToast]
  );

  const bloqueo = useMemo(
    () => bloqueoDeCierre(enCola ?? [], Date.now(), cajeroId),
    [enCola, cajeroId]
  );
  const porRegistrar = useMemo(
    () => pendientesDeCierre(enCola ?? [], cajeroId),
    [enCola, cajeroId]
  );
  // Lo que el servidor ya cuenta en el esperado no se aparta.
  const contadas = report?.contadasSinBoleto;
  const efectivoAparte = useMemo(
    () =>
      efectivoSinRegistrar(
        (enCola ?? []).filter((v) => !contadas?.includes(v.id)),
        cajeroId
      ),
    [enCola, cajeroId, contadas]
  );
  const [resolviendo, setResolviendo] = useState(false);
  const ilegible = colaIlegible || deTerminal.ilegible;
  const bloqueado = ilegible || bloqueo.kind !== 'LIBRE' || deTerminal.lista.length > 0;
  const cuantasSinRegistrar = porRegistrar.length + deTerminal.lista.length;
  const montoSinRegistrar = round2(
    [...porRegistrar, ...deTerminal.lista].reduce((s, v) => s + v.total, 0)
  );
  const efectivoFuera = round2(
    efectivoAparte +
      efectivoDeTerminal(
        deTerminal.lista.filter((v) => !contadas?.includes(v.cobro.clientSaleId ?? v.id))
      )
  );
  // Con gerente sí se cierra lo de la terminal; otro cobro sin cerrar lo sigue impidiendo.
  const cobroQueFrena = cobroSinCerrar && !esDeLaTerminal(deTerminal.lista) ? cobroSinCerrar : null;
  const devueltasDichas = (closedReport?.devueltas ?? []) as VentaCongelada[];
  const cerradoCon = closedReport?.pendientes as
    | { cuantas: number; total: number; sinLeer?: boolean }
    | undefined;

  const totalMethods = report
    ? Object.values(report.byMethod ?? {}).reduce((s, a) => s + Number(a), 0)
    : 0;

  const textoDeCerradoCon = cerradoCon
    ? cerradoCon.sinLeer
      ? 'Cerrado sin poder leer las ventas sin red de esta caja. Queda anotado en el corte.'
      : `Cerrado con ${cerradoCon.cuantas} ${
          cerradoCon.cuantas === 1 ? 'venta por revisar' : 'ventas por revisar'
        }, ${money(cerradoCon.total)}. Administración las ve en «esperan tu decisión».`
    : null;

  const dialogos = (
    <>
      <ManagerPinDialog
        open={prompt === 'DROP'}
        title="Retiro parcial de efectivo"
        detail="El importe sale del cajón y se descuenta del esperado en caja."
        confirmLabel="Registrar retiro"
        onCancel={() => setPrompt(null)}
        onConfirm={(pin) => doDrop(pin)}
      >
        <div className={styles.inlineFields}>
          <Input
            id="drop-amount"
            type="number"
            label="Importe a retirar"
            min={0}
            step="0.01"
            value={dropAmount}
            onChange={(e) => setDropAmount(e.target.value)}
            inputSize="lg"
          />
          <Input
            id="drop-note"
            label="Nota del retiro"
            value={dropNote}
            onChange={(e) => setDropNote(e.target.value)}
          />
        </div>
      </ManagerPinDialog>

      <ManagerPinDialog
        open={prompt === 'CLOSE'}
        title={
          ciego ? 'El conteo no cuadra' : `Cerrar turno con diferencia de ${money(shownVariance)}`
        }
        detail={
          ciego
            ? `Contaste ${money(shownCounted)} y la diferencia pasa de ${money(
                variancePinThreshold
              )}. Vuelve a contar o pide a gerencia que autorice el cierre.`
            : `Esperado ${money(shownExpected)} · contado ${money(shownCounted)}. Una diferencia mayor a ${money(
                variancePinThreshold
              )} requiere autorización de gerencia.`
        }
        confirmLabel="Cerrar turno"
        danger
        onCancel={() => setPrompt(null)}
        onConfirm={(pin) => closeShift(pin)}
      />

      <ManagerPinDialog
        open={prompt === 'PENDIENTES'}
        title="Cerrar con ventas por revisar"
        detail={
          ilegible
            ? 'No se pudo leer la lista de ventas sin red de esta caja. El corte queda marcado así.'
            : `${cuantasSinRegistrar === 1 ? '1 venta' : `${cuantasSinRegistrar} ventas`} por ${money(
                montoSinRegistrar
              )} ${cuantasSinRegistrar === 1 ? 'queda' : 'quedan'} en la lista de esta caja y administración ${
                cuantasSinRegistrar === 1 ? 'la' : 'las'
              } verá en «esperan tu decisión».`
        }
        confirmLabel="Cerrar corte"
        onCancel={() => setPrompt(null)}
        onConfirm={async (pin) => {
          if (motivo.trim().length < LETRAS_MOTIVO) {
            throw new Error(`Escribe el motivo: al menos ${LETRAS_MOTIVO} letras.`);
          }
          await closeShift(pin, { motivo: motivo.trim() });
        }}
      >
        <Input
          id="corte-motivo"
          label="Motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Por qué se cierra así"
          inputSize="lg"
        />
      </ManagerPinDialog>

      {SISTEMA ? (
        <ManagerPinDialog
          open={prompt === 'SIN_ASENTAR'}
          title="Faltan devoluciones por registrar"
          detail={sinAsentar}
          confirmLabel="Cerrar corte"
          onCancel={() => setPrompt(null)}
          onConfirm={(pin) => closeShift(pin)}
        />
      ) : null}

      <ManagerPinDialog
        open={prompt === 'HANDOFF'}
        title="Cambiar de cajero"
        detail="Se cierra el turno actual con el efectivo contado y se abre uno nuevo."
        confirmLabel="Entregar"
        onCancel={() => setPrompt(null)}
        onConfirm={(pin) => doHandoff(pin)}
      >
        <div className={styles.inlineFields}>
          <Input
            id="handoff-cashier"
            label="Cajero entrante (correo)"
            value={handoffCashier}
            onChange={(e) => setHandoffCashier(e.target.value)}
            placeholder="Correo del cajero que recibe"
          />
        </div>
      </ManagerPinDialog>
    </>
  );

  if (CorteSistema) {
    const hayDeTerminal =
      deTerminal.lista.length || deTerminal.devueltas.length || deTerminal.sinCobro.length;
    return (
      <PosShell
        title="Corte de caja"
        backHref="/"
        size="md"
        hotkeys={hotkeys}
        escapeGoesBack={false}
        hotkeysEnabled={!prompt && !resolviendo}
        variant="sistema"
      >
        <Suspense fallback={null}>
          <CorteSistema
            m={{
              cargado,
              cajero: cashierName,
              aviso: toast,
              reporte: report,
              porRevisar:
                enCola || hayDeTerminal ? (
                  <>
                    {enCola ? <PorRevisar ventas={enCola} alPreguntar={setResolviendo} /> : null}
                    {hayDeTerminal ? (
                      <CobrosDeCorte
                        lista={deTerminal.lista}
                        devueltas={deTerminal.devueltas}
                        sinCobro={deTerminal.sinCobro}
                        conVenta={SISTEMA}
                      />
                    ) : null}
                  </>
                ) : null,
              ventasDelTurno:
                anulaAqui && report && !closed ? (
                  <VentasDelTurno
                    ventas={report.recentSales ?? []}
                    sinRed={sinRed}
                    onCambio={refresh}
                  />
                ) : null,
              porDenominacion: useDenominations,
              onPorDenominacion: setUseDenominations,
              cuentas: counts,
              onCuenta: (denominacion, piezas) => {
                setCountTouched(true);
                setCounts((c) => ({ ...c, [String(denominacion)]: piezas }));
              },
              total: manualCounted,
              onTotal: setManualCounted,
              hayConteo: hasCount,
              ciego,
              esperado: shownExpected,
              contado: shownCounted,
              diferencia: shownVariance,
              pideGerente: needsPin,
              aparte: closed ? 0 : efectivoFuera,
              cobroQueFrena,
              bloqueo: !bloqueado
                ? []
                : [
                    ...(ilegible ? [SIN_LEER] : textosDeBloqueo(bloqueo)),
                    ...(deTerminal.lista.length
                      ? [avisoDeTerminal(deTerminal.lista, money, SISTEMA) ?? '']
                      : []),
                  ].filter(Boolean),
              verVentas: Boolean(enCola?.length),
              sinRed,
              cerrando: loading,
              onRetiro: () => setPrompt('DROP'),
              onCambiarCajero: () => setPrompt('HANDOFF'),
              onCerrar: () => (needsPin ? setPrompt('CLOSE') : void closeShift()),
              onCerrarConGerente: () => {
                setMotivo('');
                setPrompt('PENDIENTES');
              },
              cerrado: closed,
              entregado: handoffDone,
              dicho: [
                ...devueltasDichas.map(lineaDeDevuelta),
                ...(textoDeCerradoCon ? [textoDeCerradoCon] : []),
              ],
              onImprimir: () => void printCorte({ ...(report ?? {}), ...(closedReport ?? {}) }),
              onSalir: () => router.push('/login'),
              onAbrirTurno: () => router.push('/login'),
              cortes: zReports.map((z) => ({
                ...z,
                quien: terminalDisplay(z.terminalName, z.cashierId),
              })),
            }}
          />
        </Suspense>
        {dialogos}
      </PosShell>
    );
  }

  return (
    <PosShell
      title="Corte de caja"
      backHref="/"
      size="md"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      hotkeysEnabled={!prompt && !resolviendo}
      variant="v5"
      hints={[{ keys: ['Esc'], label: 'Volver a la venta' }]}
      footNote="Una diferencia grande pide el PIN de un gerente"
    >
      {/* Mismo marco que la venta (maqueta 24-12): la barra de la caja arriba y el corte en una columna centrada. */}
      <div className={styles.paginaV5}>
        <div className={styles.columnaV5}>
          <h1 className={styles.tituloV5}>Corte de caja</h1>
          {toast && (
            <p className={styles.toast} role="status">
              {toast}
            </p>
          )}

          {/* Fuera del turno: tras cerrar o cambiar de cajero, las ventas de esta caja siguen a la vista. */}
          {enCola ? <PorRevisar ventas={enCola} alPreguntar={setResolviendo} /> : null}
          {deTerminal.lista.length || deTerminal.devueltas.length || deTerminal.sinCobro.length ? (
            <CobrosDeCorte
              lista={deTerminal.lista}
              devueltas={deTerminal.devueltas}
              sinCobro={deTerminal.sinCobro}
              conVenta={SISTEMA}
            />
          ) : null}

          {!cargado ? (
            <div className={styles.esqV5} role="status" aria-label="Cargando el turno">
              <span />
              <span />
              <span />
              <i />
            </div>
          ) : !report ? (
            <EmptyState
              illustration="chart"
              title="No hay turno abierto"
              description="Abre turno con fondo inicial desde el inicio de sesión."
              action={
                <Button variant="primary" size="lg" onClick={() => router.push('/login')}>
                  Abrir turno
                </Button>
              }
            />
          ) : (
            <>
              {/* Esperado, contado, diferencia y el cierre juntos: en laptop van fijos a la derecha. */}
              <div className={styles.ladoV5}>
                <section
                  className={styles.hero}
                  role="group"
                  aria-label="Esperado, contado y diferencia"
                >
                  <div className={ciego ? styles.heroEmpty : styles.heroCell}>
                    <IconTile name="register" tone="gold" size="sm" />
                    <span>Esperado en caja</span>
                    {ciego ? (
                      <strong className={styles.heroPending}>Al cerrar</strong>
                    ) : (
                      <strong>{formatTicketAmount(shownExpected)}</strong>
                    )}
                  </div>
                  <div className={hasCount ? styles.heroCell : styles.heroEmpty}>
                    <IconTile name="cash" tone="green" size="sm" />
                    <span>Contado</span>
                    {hasCount ? (
                      <strong>{formatTicketAmount(shownCounted)}</strong>
                    ) : (
                      <strong className={styles.heroPending} title="Sin contar">
                        Sin contar
                      </strong>
                    )}
                  </div>
                  <div
                    className={
                      !hasCount || ciego
                        ? styles.heroEmpty
                        : shownVariance === 0
                          ? styles.heroOk
                          : shownVariance > 0
                            ? styles.heroWarn
                            : styles.heroBad
                    }
                  >
                    <IconTile
                      name={!hasCount || ciego || shownVariance === 0 ? 'check' : 'chart'}
                      tone={
                        !hasCount || ciego
                          ? 'slate'
                          : shownVariance === 0
                            ? 'green'
                            : shownVariance > 0
                              ? 'amber'
                              : 'red'
                      }
                      size="sm"
                    />
                    <span>Diferencia</span>
                    {ciego ? (
                      <strong className={styles.heroPending}>Al cerrar</strong>
                    ) : hasCount ? (
                      <strong>
                        {shownVariance > 0 ? '+' : ''}
                        {formatTicketAmount(shownVariance)}
                      </strong>
                    ) : (
                      <strong className={styles.heroPending}>—</strong>
                    )}
                    {/* El color del chip lo da la tarjeta: ámbar pendiente/sobrante, verde cuadrada, rojo faltante. */}
                    {/* Sin contar, «Sin contar» y el aviso de abajo ya lo dicen: el chip «Pendiente» sobraba. */}
                    {hasCount && !ciego ? (
                      <small>
                        {shownVariance === 0
                          ? 'Caja cuadrada'
                          : Math.abs(shownVariance) > variancePinThreshold
                            ? `${shownVariance > 0 ? 'Sobrante' : 'Faltante'} · pide PIN`
                            : shownVariance > 0
                              ? 'Sobrante'
                              : 'Faltante'}
                      </small>
                    ) : null}
                  </div>
                </section>
                {/* Turno sin ventas (revisor, 25-12): que se entienda por qué solo se cuenta el fondo. */}
                {efectivoFuera > 0 && !closed ? (
                  <p className={styles.vacioTurno} role="note">
                    Aparta {money(efectivoFuera)} de ventas por revisar: ese efectivo no entra en
                    «Esperado en caja».
                  </p>
                ) : report.totalTransactions === 0 ? (
                  <p className={styles.vacioTurno} role="note">
                    Este turno no tiene ventas. Solo cuenta el fondo inicial y cierra.
                  </p>
                ) : null}
                {/* Laptop: de dónde sale el esperado, en el hueco del panel (se calculaba de cabeza). */}
                {ciego ? (
                  <p className={styles.ciegoNota}>
                    Corte ciego: cuenta el efectivo sin ver cuánto debería haber. El esperado y la
                    diferencia se ven al cerrar.
                  </p>
                ) : (
                  <dl className={styles.formula} aria-label="Cómo se calcula el esperado">
                    <div>
                      <dt>Fondo inicial</dt>
                      <dd>{money(report.openingCash)}</dd>
                    </div>
                    <div>
                      <dt>+ Efectivo vendido</dt>
                      <dd>{money(report.cashSales ?? 0)}</dd>
                    </div>
                    {Number(report.efectivoSinBoleto) > 0 ? (
                      <div>
                        <dt>+ Efectivo cobrado sin boleto</dt>
                        <dd>{money(Number(report.efectivoSinBoleto))}</dd>
                      </div>
                    ) : null}
                    {Number(report.devueltoEnCaja) > 0 ? (
                      <div>
                        <dt>− Devuelto del cajón</dt>
                        <dd>{money(Number(report.devueltoEnCaja))}</dd>
                      </div>
                    ) : null}
                    {Number(report.devolucionesSinPin) > 0 ? (
                      <div>
                        <dt>Devoluciones sin PIN</dt>
                        <dd>{Number(report.devolucionesSinPin)}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>− Retiros</dt>
                      <dd>{money(report.dropsTotal ?? 0)}</dd>
                    </div>
                  </dl>
                )}
                {Number(report.devolucionesPorRegistrar) > 0 && !closed ? (
                  <p className={styles.vacioTurno} role="note">
                    Devoluciones por registrar: {money(Number(report.devolucionesPorRegistrar))}
                  </p>
                ) : null}
                {!closed && report && (
                  <>
                    <div className={styles.actions}>
                      <Button variant="secondary" size="lg" onClick={() => setPrompt('DROP')}>
                        Retiro parcial
                      </Button>
                      <Button
                        variant="secondary"
                        size="lg"
                        disabled={!countEntered || Boolean(cobroQueFrena) || bloqueado}
                        aria-describedby={bloqueado ? 'corte-pendientes' : undefined}
                        onClick={() => setPrompt('HANDOFF')}
                      >
                        Cambiar cajero
                      </Button>
                      {/* Teléfono: barra fija con lo contado y la diferencia junto al botón (se contaba a ciegas). */}
                      <div className={styles.cierre}>
                        <p className={styles.cierreCifras} aria-hidden="true">
                          <b>
                            {hasCount
                              ? `Contado ${formatTicketAmount(shownCounted)}`
                              : 'Sin contar'}
                          </b>
                          <span>
                            Diferencia{ciego ? ' al cerrar' : ' '}
                            {ciego
                              ? ''
                              : hasCount
                                ? `${shownVariance > 0 ? '+' : ''}${formatTicketAmount(shownVariance)}`
                                : '—'}
                          </span>
                        </p>
                        <TicketButton
                          className={botonOro}
                          fullWidth
                          disabled={loading || !countEntered || Boolean(cobroQueFrena) || bloqueado}
                          aria-describedby={
                            cobroQueFrena
                              ? 'corte-cobro'
                              : bloqueado
                                ? 'corte-pendientes'
                                : countEntered
                                  ? undefined
                                  : 'corte-reason'
                          }
                          onClick={() => (needsPin ? setPrompt('CLOSE') : void closeShift())}
                        >
                          {loading ? 'Cerrando corte' : 'Cerrar corte'}
                        </TicketButton>
                      </div>
                    </div>
                    {bloqueado ? (
                      <div id="corte-pendientes" className={styles.bloqueo} role="status">
                        {ilegible ? (
                          <p>{SIN_LEER}</p>
                        ) : (
                          textosDeBloqueo(bloqueo).map((t) => <p key={t}>{t}</p>)
                        )}
                        {deTerminal.lista.length ? (
                          <p>{avisoDeTerminal(deTerminal.lista, money, SISTEMA)}</p>
                        ) : null}
                        <p>
                          {sinRed
                            ? 'Sin red el corte no se puede registrar. Puedes salir: las ventas quedan guardadas en esta caja.'
                            : 'Si no se puede resolver ahora, un gerente cierra el corte con su PIN y un motivo.'}
                        </p>
                        {!sinRed && !countEntered && !cobroQueFrena ? (
                          <p>Primero cuenta el efectivo.</p>
                        ) : null}
                        <div className={styles.bloqueoAcciones}>
                          {deTerminal.lista.length && !enCola?.length ? null : (
                            <a href="#por-revisar">Ver las ventas</a>
                          )}
                          <button
                            type="button"
                            disabled={sinRed || loading || !countEntered || Boolean(cobroQueFrena)}
                            onClick={() => {
                              setMotivo('');
                              setPrompt('PENDIENTES');
                            }}
                          >
                            Cerrar con gerente
                          </button>
                        </div>
                      </div>
                    ) : null}
                    <ReasonNote
                      id="corte-reason"
                      show={!countEntered && !loading}
                      className={styles.reason}
                    >
                      Cuenta el efectivo para cerrar
                    </ReasonNote>
                    <ReasonNote
                      id="corte-cobro"
                      show={Boolean(cobroQueFrena)}
                      className={styles.reason}
                    >
                      {cobroQueFrena && cobroQueFrena.card > 0
                        ? `La terminal cobró ${money(cobroQueFrena.card)} en una venta sin cerrar. `
                        : 'Hay un cobro sin cerrar. '}
                      Ve a Venta para repetirlo o revisarlo con supervisor: el turno no cierra hasta
                      resolverlo.
                    </ReasonNote>
                  </>
                )}
              </div>

              <Card padding="md" className={`${styles.section} ${styles.arqueo}`}>
                <CardHeader as="h2" title="Arqueo de efectivo" />
                {/* Fondo, efectivo y retiros ya salen en la cuenta del esperado (junto a Esperado): aquí solo sin ella. */}
                <dl className={styles.details}>
                  <div className={ciego ? undefined : styles.enFormula}>
                    <dt>Fondo inicial</dt>
                    <dd>{money(report.openingCash)}</dd>
                  </div>
                  {report.cashSales == null ? null : (
                    <div className={styles.enFormula}>
                      <dt>Efectivo</dt>
                      <dd>{money(report.cashSales)}</dd>
                    </div>
                  )}
                  <div className={ciego ? undefined : styles.enFormula}>
                    <dt>Retiros</dt>
                    <dd>
                      {(report.dropsTotal ?? 0) > 0 ? '−' : ''}
                      {money(report.dropsTotal ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt>Tarjeta</dt>
                    <dd>{money(report.cardSales)}</dd>
                  </div>
                  <div>
                    <dt>Cortesías</dt>
                    <dd>{report.compCount ?? 0}</dd>
                  </div>
                </dl>

                {!closed && (
                  <>
                    <SegmentedControl
                      label="Método de conteo"
                      className={styles.segmented}
                      fullWidth
                      value={useDenominations ? 'denoms' : 'total'}
                      onValueChange={(v) => setUseDenominations(v === 'denoms')}
                      options={[
                        { value: 'denoms', label: 'Por denominación' },
                        { value: 'total', label: 'Escribir total' },
                      ]}
                    />

                    {useDenominations ? (
                      <ul className={styles.denoms}>
                        {MXN_DENOMINATIONS.map((d) => (
                          <li key={d}>
                            <span>{denomLabel(d)}</span>
                            <input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              placeholder="0"
                              value={counts[String(d)] ?? ''}
                              onChange={(e) => {
                                setCountTouched(true);
                                setCounts((c) => ({
                                  ...c,
                                  [String(d)]: Math.max(0, Number(e.target.value) || 0),
                                }));
                              }}
                              aria-label={`Piezas de ${denomLabel(d)}`}
                            />
                            {/* El subtotal aparece al contar (antes, once «$0.00» grises). */}
                            <em>
                              {Number(counts[String(d)]) > 0
                                ? money(d * Number(counts[String(d)]))
                                : ''}
                            </em>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Input
                        id="manual-counted"
                        type="number"
                        label="Efectivo contado (MXN)"
                        min={0}
                        step="0.01"
                        value={manualCounted}
                        onChange={(e) => setManualCounted(e.target.value)}
                        inputSize="lg"
                        className={styles.countField}
                      />
                    )}
                  </>
                )}
              </Card>

              {report.cashDrops && report.cashDrops.length > 0 && (
                <Card padding="md" className={styles.section}>
                  <CardHeader as="h2" title="Retiros del turno" />
                  <ul className={styles.drops}>
                    {report.cashDrops.map((d, i) => (
                      <li key={`${d.at ?? i}`}>
                        <strong>{money(Number(d.amount))}</strong>
                        <span>{d.note || 'Sin nota'}</span>
                        <em>{d.at ? uiTime(new Date(d.at)) : ''}</em>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {anulaAqui && !closed ? (
                <VentasDelTurno
                  className={styles.section}
                  ventas={report.recentSales ?? []}
                  sinRed={sinRed}
                  onCambio={refresh}
                />
              ) : null}

              {totalMethods > 0 && (
                <Card padding="md" className={styles.section}>
                  <CardHeader as="h2" title="Desglose por método" />
                  <ul className={styles.breakdown}>
                    {Object.entries(report.byMethod).map(([m, a]) => {
                      const amount = Number(a);
                      const pct = totalMethods ? Math.round((amount / totalMethods) * 100) : 0;
                      const look = METHOD_LOOK[m] ?? METHOD_LOOK.OTHER;
                      return (
                        <li
                          key={m}
                          style={{ '--tone': `var(--tone-${look.tone})` } as CSSProperties}
                        >
                          <IconTile name={look.glyph} tone={look.tone} size="sm" />
                          <div className={styles.methodInfo}>
                            <strong>
                              {m === 'CASH'
                                ? 'Efectivo'
                                : m === 'CARD'
                                  ? 'Tarjeta'
                                  : m === 'COMP'
                                    ? 'Cortesía'
                                    : m === 'MIXED'
                                      ? 'Mixto'
                                      : m}
                            </strong>
                            <div className={styles.bar}>
                              <span style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <span className={styles.amount}>{money(amount)}</span>
                          <Badge tone="neutral" variant="outline" size="sm">
                            {pct}%
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              )}
            </>
          )}

          {closed && (
            <Card padding="md" className={styles.doneCard}>
              <Badge tone="success" variant="soft" dot>
                {handoffDone ? 'Turno entregado' : 'Turno cerrado'}
              </Badge>
              <p>
                {handoffDone
                  ? 'Turno entregado al cajero entrante.'
                  : 'Corte guardado en el sistema.'}
              </p>
              {devueltasDichas.map((v) => (
                <p key={v.id} className={styles.marcado}>
                  {lineaDeDevuelta(v)}
                </p>
              ))}
              {textoDeCerradoCon ? <p className={styles.marcado}>{textoDeCerradoCon}</p> : null}
              <div className={styles.doneActions}>
                <TicketButton
                  fullWidth
                  onClick={() => printCorte({ ...(report ?? {}), ...(closedReport ?? {}) })}
                >
                  Imprimir corte
                </TicketButton>
                <Button variant="outline" onClick={() => router.push('/login')}>
                  Salir
                </Button>
              </div>
            </Card>
          )}

          {cargado && zReports.length > 0 && (
            <Card padding="md" className={styles.section}>
              <CardHeader as="h2" title="Cortes anteriores" />
              <ul className={styles.zList}>
                {zReports.map((z) => {
                  const when = z.closedAt ? formatDateTime(z.closedAt) : z.id.slice(0, 8);
                  const who = terminalDisplay(z.terminalName, z.cashierId);
                  const diff = z.variance;
                  const marca = z.pendientes ? (
                    <span className={styles.marcado}>
                      Con {z.pendientes.cuantas} por revisar, {money(z.pendientes.total)}
                    </span>
                  ) : null;
                  if (diff == null || !Number.isFinite(diff)) {
                    return (
                      <li key={z.id}>
                        <strong>{when}</strong>
                        <span>{who}</span>
                        {marca}
                        <em>—</em>
                      </li>
                    );
                  }
                  return (
                    <li key={z.id}>
                      <strong>{when}</strong>
                      <span>{who}</span>
                      {marca}
                      <em className={styles.zDiff}>
                        <NamedStatus status={diff === 0 ? 'cuadrado' : 'descuadrado'} />
                        <span
                          className={
                            diff === 0 ? undefined : diff > 0 ? styles.moneyIn : styles.moneyOut
                          }
                        >
                          {formatTicketAmount(diff)}
                        </span>
                      </em>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>

      {dialogos}
    </PosShell>
  );
}
