/**
 * Lo del aparato que comparten la caja, la pantalla «Devuelve» y su confirmación: el candado por venta congelada (otra
 * pestaña no la toca mientras esta la tenga), «Lo resuelve el gerente» y la pregunta al servidor antes de devolver.
 */
import {
  DEVOLUCION_SIN_GUARDAR,
  borrarCongelada,
  conResto,
  conTope,
  devolucionDe,
  devuelta,
  guardarCongelada,
  idDeDevolucion,
  leerCongelada,
  leerFallaDeDevolucion,
  listarCongeladas,
  partesDeDevolucion,
  soltarRespaldo,
  tomarRespaldo,
  trasConsultar,
  type FallaDeCobro,
  type VentaCongelada,
  textoDeFalla,
} from './cobro-terminal';
import { ApiError } from './auth';
import { friendlyError } from './errors';
import { addRefund, resolveRefund } from './pending-refunds';
import { getCashierId, getSessionId, releasePosHolds, reviewSale } from './pos';
import { money } from './cash';
import { anotarVenta, devolverVenta, registrarVenta } from './venta-de-caja';

/** Cambió en esta pestaña una venta guardada (el evento `storage` solo llega a las otras). */
export const CONGELADAS_EVENT = 'bt-congeladas';
const avisarCambio = () => window.dispatchEvent(new Event(CONGELADAS_EVENT));

const candados = new Map<string, Promise<(() => void) | null>>();
const PESTANA = Math.random().toString(36).slice(2);

export function tomar(id: string): Promise<boolean> {
  let pedido = candados.get(id);
  if (!pedido) {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    pedido = locks
      ? new Promise((listo) => {
          void locks.request(`bt-congelada-${id}`, { ifAvailable: true }, (candado) => {
            if (!candado) {
              listo(null);
              return undefined;
            }
            return new Promise<void>((libre) => listo(libre));
          });
        })
      : Promise.resolve(
          tomarRespaldo(localStorage, id, PESTANA, Date.now())
            ? () => soltarRespaldo(localStorage, id, PESTANA)
            : null
        );
    candados.set(id, pedido);
  }
  return pedido.then((libre) => {
    if (!libre) candados.delete(id);
    return Boolean(libre);
  });
}

export function soltar(id: string) {
  void candados.get(id)?.then((libre) => libre?.());
  candados.delete(id);
}

/** Sin `navigator.locks` el candado caduca: se refresca mientras se tenga. */
export function refrescarCandados() {
  if (navigator.locks) return;
  for (const id of candados.keys()) tomarRespaldo(localStorage, id, PESTANA, Date.now());
}

export function soltarTodosSinLocks() {
  if (!navigator.locks) for (const id of [...candados.keys()]) soltar(id);
}

/** Hace algo con una venta congelada solo si nadie más la tiene. `null` = la tiene otra pestaña. */
export async function conCandado<T>(id: string, hacer: () => T): Promise<Awaited<T> | null> {
  const yaMia = candados.has(id);
  if (!(await tomar(id))) return null;
  try {
    return await hacer();
  } finally {
    if (!yaMia) soltar(id);
  }
}

/**
 * «Lo resuelve el gerente»: la venta sigue por devolver y deja de tapar la caja, pero se sigue avisando hasta que salga
 * en un corte.
 */
export function dejarAlGerente(id: string) {
  const v = listarCongeladas(localStorage).find((x) => idDeDevolucion(x) === id);
  if (v && !v.enCorte && guardarCongelada(localStorage, { ...v, apartadaAlGerente: true })) {
    avisarCambio();
    return;
  }
  resolveRefund(id);
}

/** «Ver» en el aviso: vuelve a ponerse delante. */
export function reabrirDevolucion(id: string) {
  const v = listarCongeladas(localStorage).find((x) => idDeDevolucion(x) === id);
  if (v) guardarCongelada(localStorage, { ...v, apartadaAlGerente: false });
  avisarCambio();
}

export type RespuestaAntesDeDevolver =
  | { tipo: 'PUEDE_DEVOLVER' }
  | { tipo: 'VENDIDA'; folio: string | null }
  | { tipo: 'EN_PROCESO' }
  | { tipo: 'NO_SE_GUARDO' };

/** Pregunta al servidor por la clave de la venta, con el PIN de gerente, antes de dejar devolver. */
export async function consultarAntesDeDevolver(
  v: VentaCongelada,
  managerPin: string
): Promise<RespuestaAntesDeDevolver> {
  const r = await reviewSale({
    terminalId: v.cobro.terminalId,
    clientSaleId: v.cobro.clientSaleId ?? v.id,
    managerPin,
    cashToRefund: v.forma === 'CASH' ? v.total : (v.efectivo?.importe ?? 0),
    cardToRefund: v.tarjeta,
    sessionId: v.cobro.sessionId,
    registraDevoluciones: true,
  });
  const hecho = await conCandado<RespuestaAntesDeDevolver>(v.id, () => {
    const actual = leerCongelada(localStorage, v.id);
    if (!actual) return { tipo: 'NO_SE_GUARDO' };
    const despues = trasConsultar(actual, r.decision);
    if (despues === 'VENDIDA') return { tipo: 'VENDIDA', folio: r.publicId };
    if (despues === 'EN_PROCESO') return { tipo: 'EN_PROCESO' };
    return guardarCongelada(localStorage, despues)
      ? { tipo: 'PUEDE_DEVOLVER' }
      : { tipo: 'NO_SE_GUARDO' };
  });
  if (hecho?.tipo === 'PUEDE_DEVOLVER') avisarCambio();
  return hecho ?? { tipo: 'NO_SE_GUARDO' };
}

export type ResultadoDeDevolver =
  | { tipo: 'ANOTADA' }
  /** El servidor pide PIN de gerente y motivo (efectivo de por medio, o la venta es de otro cajero). */
  | { tipo: 'PIDE_PIN'; texto?: string }
  | { tipo: 'AVISO'; texto: string };

const OCUPADA = 'La venta está abierta en otra pestaña o se está enviando: espera un momento.';
const NO_ESTA = 'No se pudo guardar la referencia. Anótala y avisa al gerente.';

function fallaDe(e: unknown): FallaDeCobro {
  return e instanceof ApiError
    ? {
        status: e.status,
        code: (e.body as { code?: string } | null | undefined)?.code,
        mensaje: e.message,
        texto: textoDeFalla(
          e.status,
          e.message,
          friendlyError(e, 'No se pudo registrar la devolución.')
        ),
      }
    : { mensaje: e instanceof Error ? e.message : '' };
}

/**
 * Manda la devolución al servidor y dice cuánto queda por devolver según él y si la dejó «por registrar».
 */
async function enviarDevolucion(
  v: VentaCongelada,
  gerente?: { pin: string; motivo: string },
  sinRed = false
) {
  const partes = partesDeDevolucion(v);
  // Para devolver en dos partes el servidor tiene que conocer la venta entera.
  if (partes.length > 1 && !v.conocida) {
    await conTope((senal) => anotarVenta(v, senal, gerente?.pin));
  }
  let resto = 0;
  let porRegistrar = false;
  for (const parte of partes) {
    const fila = await conTope((senal) => devolverVenta(v, parte, gerente, senal, sinRed));
    resto = fila.porDevolver ?? 0;
    porRegistrar = Boolean(fila.porRegistrar);
  }
  return { resto, porRegistrar };
}

/** El servidor aún tiene algo por devolver: la venta y su aviso quedan con esa cifra. */
function quedaPorDevolver(v: VentaCongelada, resto: number): boolean {
  const queda = conResto(v, resto);
  if (!guardarCongelada(localStorage, queda)) return false;
  resolveRefund(idDeDevolucion(v));
  addRefund(devolucionDe(queda, new Date().toISOString()));
  avisarCambio();
  return true;
}

/**
 * «Marcar devuelto»: se dice al servidor y queda en el aparato. Sin señal queda aquí y se sube al volver. Con candado y
 * sobre lo guardado ahora: otra pestaña o un reintento pudieron cambiarla.
 */
export async function marcarDevuelta(
  v: VentaCongelada,
  referencia: string,
  gerente?: { pin: string; motivo: string },
  enEfectivo = false
): Promise<ResultadoDeDevolver> {
  // Con efectivo de por medio, no poder guardar se dice con todas sus letras.
  const noEsta = enEfectivo ? DEVOLUCION_SIN_GUARDAR : NO_ESTA;
  const hecho = await conCandado(v.id, async (): Promise<ResultadoDeDevolver> => {
    const actual = leerCongelada(localStorage, v.id);
    if (actual?.estado === 'DEVUELTA') return { tipo: 'ANOTADA' };
    // La llave queda guardada antes de enviar: si la respuesta se pierde, el reintento no la asienta otra vez.
    const conLlave = actual && { ...actual, devolucionId: actual.devolucionId ?? crypto.randomUUID() };
    const d = conLlave && devuelta({ ...conLlave, tarjetaEnEfectivo: enEfectivo }, referencia);
    if (!conLlave || !d || !guardarCongelada(localStorage, conLlave)) {
      return { tipo: 'AVISO', texto: noEsta };
    }
    // El turno en que salió el dinero, por si se sube después.
    const conTurno = { ...d, devueltaEnTurno: getSessionId() ?? d.cobro.sessionId };
    let subida = false;
    let resto = 0;
    if (navigator.onLine) {
      try {
        ({ resto } = await enviarDevolucion(conTurno, gerente));
        subida = true;
      } catch (e) {
        const f = fallaDe(e);
        const que = leerFallaDeDevolucion(f);
        if (que === 'PIDE_PIN') return { tipo: 'PIDE_PIN', texto: f.texto };
        if (que !== 'SIN_RED') return { tipo: 'AVISO', texto: f.texto ?? f.mensaje };
      }
    }
    if (resto > 0) {
      return quedaPorDevolver(conLlave, resto)
        ? { tipo: 'AVISO', texto: `Todavía quedan ${money(resto)} por devolver.` }
        : { tipo: 'AVISO', texto: noEsta };
    }
    if (!guardarCongelada(localStorage, { ...conTurno, subida })) {
      return { tipo: 'AVISO', texto: noEsta };
    }
    // Una anotada que se devuelve deja libres sus lugares.
    const holds = conLlave.estado === 'PENDIENTE' ? conLlave.cobro.holdIds : undefined;
    if (holds?.length) void releasePosHolds(holds).catch(() => undefined);
    return { tipo: 'ANOTADA' };
  });
  if (hecho?.tipo === 'ANOTADA') {
    resolveRefund(idDeDevolucion(v));
    avisarCambio();
  }
  return hecho ?? { tipo: 'AVISO', texto: OCUPADA };
}

/** Sube una devolución que quedó solo en el aparato. */
export async function subirDevolucion(v: VentaCongelada): Promise<void> {
  // Sin PIN solo la sube quien la cobró: con otra sesión el servidor la rechaza.
  const cajero = getCashierId();
  if (cajero && v.cobro.cashierId && v.cobro.cashierId !== cajero) return;
  await conCandado(v.id, async () => {
    const actual = leerCongelada(localStorage, v.id);
    if (!actual || actual.estado !== 'DEVUELTA' || actual.subida || actual.porRegistrar) return;
    let r = { resto: 0, porRegistrar: false };
    try {
      r = await enviarDevolucion(actual, undefined, true);
    } catch (e) {
      // Si el servidor la da por vendida ya no hay nada que subir; lo demás se intenta después.
      if (leerFallaDeDevolucion(fallaDe(e)) !== 'VENDIDA') return;
    }
    if (r.resto > 0) quedaPorDevolver(actual, r.resto);
    else {
      guardarCongelada(localStorage, {
        ...actual,
        ...(r.porRegistrar ? { porRegistrar: true } : { subida: true }),
      });
    }
  });
}

/**
 * «Registrar devolución» en el corte: el gerente registra lo que ya se devolvió. Si el servidor la tiene «por registrar»
 * se registra esa; si solo está en este aparato, se manda con su PIN.
 */
export async function registrarDevolucion(
  v: VentaCongelada,
  gerente: { pin: string; motivo: string }
): Promise<ResultadoDeDevolver> {
  const hecho = await conCandado(v.id, async (): Promise<ResultadoDeDevolver> => {
    const actual = leerCongelada(localStorage, v.id);
    let resto = 0;
    try {
      if (v.porRegistrar) await conTope((senal) => registrarVenta(v, gerente, senal));
      else if (actual) ({ resto } = await enviarDevolucion(actual, gerente));
      else return { tipo: 'AVISO', texto: NO_ESTA };
    } catch (e) {
      const f = fallaDe(e);
      return { tipo: 'AVISO', texto: f.texto ?? f.mensaje };
    }
    if (resto > 0 && actual) {
      return quedaPorDevolver(actual, resto)
        ? { tipo: 'AVISO', texto: `Todavía quedan ${money(resto)} por devolver.` }
        : { tipo: 'AVISO', texto: NO_ESTA };
    }
    if (actual) {
      guardarCongelada(localStorage, {
        ...actual,
        estado: 'DEVUELTA',
        subida: true,
        porRegistrar: false,
      });
    }
    return { tipo: 'ANOTADA' };
  });
  if (hecho?.tipo === 'ANOTADA') {
    resolveRefund(idDeDevolucion(v));
    avisarCambio();
  }
  return hecho ?? { tipo: 'AVISO', texto: OCUPADA };
}

/** El servidor dijo que sí quedó vendida: no hay nada que devolver. */
export function descartarVendida(v: VentaCongelada) {
  borrarCongelada(localStorage, v.id);
  resolveRefund(idDeDevolucion(v));
  avisarCambio();
}
