import { COMPENSATION_NOTE_PREFIX } from '../modules/notification/refund-policy';
import { fueCambioDeBoletos } from './payment-parts';

/**
 * La cuenta del dinero de una venta (26-12-2026). Aquí, y solo aquí, se decide cuánto queda por devolver: la caja, la
 * lista, el corte, el panel, los reembolsos y el cierre de la orden leen esta cuenta. Todo en centavos.
 *
 *  - Cobrado: el asiento de la orden; sin asiento, lo que dijo la terminal (la venta anotada).
 *  - Devuelto: reembolsos completados (sin la bonificación del art. 92 Bis) y lo devuelto en caja que aún no es reembolso.
 *  - Por devolver: lo cobrado menos lo devuelto, cuando la venta ya no va a tener boletos. Puede haberse devuelto antes
 *    de que llegara el cobro: no es deuda, y el cobro que llegue después lo compensa.
 */

export type Forma = 'CASH' | 'CARD' | 'MIXED';
export type EstadoDeVenta =
  | 'REGISTRADA'
  | 'SIN_REGISTRAR'
  | 'POR_DEVOLVER'
  | 'DEVUELTA'
  | 'ANULADA';

export type ReembolsoDeDinero = {
  id?: string;
  amount: unknown;
  status: string;
  notes?: string | null;
};

export type OrdenConDinero = {
  status: string;
  totalAmount: unknown;
  posOps?: unknown;
  paymentMethod?: unknown;
  payment?: { amount: unknown; status?: string | null } | null;
  refunds?: ReembolsoDeDinero[];
  /** PENDING_REFUND sin asiento (antes del 25-12-2026): `false` si ningún intent prueba el cobro. */
  cobradoSinAsiento?: boolean;
};

/** La venta como la anotó la caja. */
export type VentaAnotada = {
  monto?: unknown;
  sinCobro?: boolean | null;
  cerradaEn?: unknown;
  cerradaPor?: string | null;
};

export type DevolucionAsentada = {
  id?: string;
  llave?: string;
  monto?: unknown;
  delCajon?: unknown;
  refundId?: string | null;
  /** Cuánto de `monto` ya es reembolso de la orden. */
  espejado?: unknown;
  /** Anotada en la caja sin conexión y sin PIN: el dinero ya salió, falta que el gerente la registre. */
  porRegistrar?: boolean | null;
};

export type Cuenta = {
  /** La venta tiene (o tuvo) boletos: aquí no hay nada que devolver. */
  conBoletos: boolean;
  /** Ya no va a tener boletos: lo cobrado hay que devolverlo. */
  sinBoletos: boolean;
  asentado: number | null;
  /** Asiento; sin él, lo anotado. `null` = nadie sabe cuánto fue. */
  cobrado: number | null;
  devuelto: number;
  /** La parte de `devuelto` que el gerente todavía no registra. No se vuelve a pedir, pero la venta no está cerrada. */
  porRegistrar: number;
  /** Reembolsos pedidos y sin cerrar. */
  enCurso: number;
  /** `null` = monto por confirmar. */
  porDevolver: number | null;
  /** Tope de una devolución nueva. `null` = no se conoce ninguna cifra. */
  disponible: number | null;
};

const CON_BOLETOS = ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'];
export const ESTADOS_SIN_BOLETOS = ['PENDING_REFUND', 'CANCELLED', 'FAILED'] as const;

export const enCentavos = (v: unknown) => Math.round(Number(v) * 100);
export const enPesos = (c: number) => c / 100;

export const opsDe = (posOps: unknown) =>
  (posOps && typeof posOps === 'object' && !Array.isArray(posOps) ? posOps : {}) as Record<
    string,
    unknown
  >;

/** Orden cobrada por una caja desde esta versión (la marca la pone el servidor): deshecha o fallida, sigue debiendo. */
export const esCobroDeCaja = (orden: { posOps?: unknown }) => opsDe(orden.posOps).cobroDeCaja === true;

/** La caja que cobró registra lo que devuelve (lo declara al vender): sin boletos, su efectivo cuenta en el cajón. */
export const registraDevoluciones = (orden?: { posOps?: unknown } | null) =>
  opsDe(orden?.posOps).registraDevoluciones === true;

/** De una devolución de caja, lo que todavía no consta como reembolso de la orden (en centavos). */
export const sinEspejo = (d: DevolucionAsentada) =>
  d.monto == null
    ? 0
    : Math.max(0, enCentavos(d.monto) - enCentavos(d.espejado ?? (d.refundId ? d.monto : 0)));

const sumaSinEspejo = (lista: DevolucionAsentada[]) =>
  lista.reduce((total, d) => total + sinEspejo(d), 0);

/** El dinero entró según el asiento (un cobro fallido, pendiente o anulado no). */
export const cobroAsentado = (pago?: { status?: string | null } | null) =>
  !!pago && !['FAILED', 'PENDING', 'CANCELLED'].includes(pago.status ?? 'COMPLETED');

/** La indemnización por cancelar el evento se paga además: no es devolver lo cobrado. */
export const esBonificacion = (r: { notes?: string | null }) =>
  !!r.notes?.startsWith(COMPENSATION_NOTE_PREFIX);

export const reembolsosDeLoCobrado = <T extends ReembolsoDeDinero>(refunds?: T[] | null) =>
  (refunds ?? []).filter((r) => !esBonificacion(r));

const sumar = <T>(lista: T[], de: (x: T) => unknown) =>
  lista.reduce((total, x) => total + enCentavos(de(x) ?? 0), 0);

/**
 * Lo que ya salió (`devuelto`, contando lo de la caja sin reembolso) y lo pedido sin cerrar (`enCurso`) de un cobro, en
 * centavos. Es la única cuenta de reembolsos: la usan la venta, el espejo y el panel.
 */
export function loComprometido(refunds?: ReembolsoDeDinero[] | null, enCaja = 0) {
  const reembolsos = reembolsosDeLoCobrado(refunds);
  const de = (status: string) =>
    sumar(
      reembolsos.filter((r) => r.status === status),
      (r) => r.amount
    );
  return { devuelto: de('COMPLETED') + enCaja, enCurso: de('PENDING') };
}

export function cuentaDeVenta(p: {
  orden?: OrdenConDinero | null;
  venta?: VentaAnotada | null;
  devoluciones?: DevolucionAsentada[];
}): Cuenta {
  const orden = p.orden ?? null;
  const venta = p.venta ?? null;
  const devoluciones = p.devoluciones ?? [];
  const conBoletos = !!orden && CON_BOLETOS.includes(orden.status);
  const sinBoletos =
    !conBoletos &&
    (!!venta?.cerradaEn ||
      (!!orden && (ESTADOS_SIN_BOLETOS as readonly string[]).includes(orden.status)));
  // Al deshacer un cambio de boletos no entró el total de la venta nueva.
  const cambio = !!orden && fueCambioDeBoletos(orden.posOps);
  let asentado: number | null = null;
  if (orden && cobroAsentado(orden.payment)) asentado = enCentavos(orden.payment!.amount);
  else if (orden?.status === 'PENDING_REFUND' && !cambio && orden.cobradoSinAsiento !== false) {
    asentado = enCentavos(orden.totalAmount);
  }
  const { devuelto, enCurso } = loComprometido(orden?.refunds, sumaSinEspejo(devoluciones));
  const porRegistrar = sumaSinEspejo(devoluciones.filter((d) => d.porRegistrar));
  const anotado = !venta
    ? null
    : venta.sinCobro
      ? 0
      : venta.monto == null
        ? null
        : enCentavos(venta.monto);
  const cobrado = asentado ?? (venta ? anotado : 0);

  let porDevolver: number | null = 0;
  if (sinBoletos && !(cambio && orden?.status !== 'PENDING_REFUND')) {
    porDevolver =
      cobrado == null ? (devoluciones.length ? 0 : null) : Math.max(0, cobrado - devuelto);
  }

  // «Sin cobro» no pone tope: si la caja devuelve algo, salió dinero y queda escrito.
  const base =
    asentado ??
    (venta && !venta.sinCobro && venta.monto != null
      ? enCentavos(venta.monto)
      : orden
        ? enCentavos(orden.totalAmount)
        : null);
  // Si nadie sabe cuánto fue, una sola devolución con cifra: no hay tope con qué medir una segunda. De un cambio de
  // boletos solo se devuelve lo que se sepa que quedó por devolver.
  const disponible = cambio
    ? (porDevolver ?? 0)
    : base != null
      ? Math.max(0, base - devuelto)
      : devoluciones.some((d) => d.monto != null)
        ? 0
        : null;

  return {
    conBoletos,
    sinBoletos,
    asentado,
    cobrado,
    devuelto,
    porRegistrar,
    enCurso,
    porDevolver,
    disponible,
  };
}

/**
 * Cuánto de lo cobrado fue en efectivo y cuánto con tarjeta, en centavos. `conocido: false` = mixta de la que nadie dijo
 * el reparto: no se calcula ni se supone. Con el total sin confirmar, las cifras van en `null`.
 */
export function repartoDelCobro(
  forma: Forma,
  total: number | null,
  ...efectivos: number[]
): { conocido: boolean; efectivo: number | null; tarjeta: number | null } {
  if (forma === 'CASH') return { conocido: true, efectivo: total, tarjeta: total == null ? null : 0 };
  if (forma === 'CARD') return { conocido: true, efectivo: total == null ? null : 0, tarjeta: total };
  const efectivo = efectivos.find((e) => total != null && e > 0 && e < total);
  return efectivo == null
    ? { conocido: false, efectivo: null, tarjeta: null }
    : { conocido: true, efectivo, tarjeta: total! - efectivo };
}

/**
 * Lo que falta devolver, por forma de pago. Lo que salió del cajón cubre primero la parte en efectivo y lo devuelto por
 * otro lado, la de tarjeta; lo que sobra de una pasa a la otra. La suma es siempre `porDevolver`.
 */
export function porDevolverPorForma(
  cuenta: Cuenta,
  reparto: { efectivo: number | null; tarjeta: number | null },
  devoluciones: DevolucionAsentada[]
): { efectivo: number | null; tarjeta: number | null } {
  const { porDevolver } = cuenta;
  if (porDevolver === 0) return { efectivo: 0, tarjeta: 0 };
  if (porDevolver == null || reparto.efectivo == null || reparto.tarjeta == null) {
    return { efectivo: null, tarjeta: null };
  }
  const delCajon = sumar(devoluciones, (d) => d.delCajon);
  const porOtroLado = Math.max(0, cuenta.devuelto - delCajon);
  const efectivo = Math.min(
    porDevolver,
    Math.max(0, reparto.efectivo - delCajon - Math.max(0, porOtroLado - reparto.tarjeta))
  );
  return { efectivo, tarjeta: porDevolver - efectivo };
}

/** Lo que un reembolso del panel o del banco todavía puede sacar de lo cobrado. */
export const porReembolsar = (cuenta: Cuenta) =>
  cuenta.asentado == null ? 0 : Math.max(0, cuenta.asentado - cuenta.devuelto - cuenta.enCurso);

/** El estado que ven las cajas: se calcula, no se guarda. */
export function estadoDeVenta(
  cuenta: Cuenta,
  orden?: { status: string } | null,
  venta?: VentaAnotada | null,
  devoluciones: DevolucionAsentada[] = []
): EstadoDeVenta {
  if (orden?.status === 'REFUNDED') return 'DEVUELTA';
  if (cuenta.conBoletos) return 'REGISTRADA';
  if (!cuenta.sinBoletos) return 'SIN_REGISTRAR';
  if (cuenta.porDevolver !== 0 || cuenta.porRegistrar > 0) {
    return venta?.cerradaPor === 'GERENTE' ? 'ANULADA' : 'POR_DEVOLVER';
  }
  return cuenta.devuelto > 0 || devoluciones.length ? 'DEVUELTA' : 'ANULADA';
}

export type Decision =
  | { tipo: 'REPETIDA'; delCajon: number }
  | { tipo: 'DISTINTA' }
  | { tipo: 'NADA' }
  | { tipo: 'FALTA_DEL_CAJON' }
  | { tipo: 'MONTO_INVALIDO' }
  | { tipo: 'ASENTAR'; monto: number; delCajon: number };

/**
 * ¿Qué se asienta con esta devolución? `venta.forma` es cómo se cobró. Con el mismo `llave` ya asentado es un reintento:
 * no se asienta otra vez, y si pide otra cifra u otro origen del dinero se rechaza.
 */
export function decidirDevolucion(
  cuenta: Cuenta,
  previas: DevolucionAsentada[],
  pedido: { llave: string; monto?: number | null; delCajon?: boolean | null; forma: Forma }
): Decision {
  const delCajon = pedido.delCajon ?? (pedido.forma === 'CASH' ? true : null);
  if (delCajon == null) return { tipo: 'FALTA_DEL_CAJON' };
  const previa = previas.find((d) => d.llave === pedido.llave);
  if (previa) {
    const otroMonto =
      pedido.monto != null && previa.monto != null && enCentavos(previa.monto) !== pedido.monto;
    const delCajonAntes = enCentavos(previa.delCajon ?? 0);
    const otroOrigen = pedido.delCajon != null && pedido.delCajon !== delCajonAntes > 0;
    return otroMonto || otroOrigen
      ? { tipo: 'DISTINTA' }
      : { tipo: 'REPETIDA', delCajon: delCajonAntes };
  }
  if (cuenta.disponible === 0) return { tipo: 'NADA' };
  const monto = pedido.monto ?? cuenta.disponible;
  if (monto == null || monto <= 0) return { tipo: 'MONTO_INVALIDO' };
  if (cuenta.disponible != null && monto > cuenta.disponible) return { tipo: 'MONTO_INVALIDO' };
  return { tipo: 'ASENTAR', monto, delCajon: delCajon ? monto : 0 };
}

/**
 * «Ya se resolvió»: cierra lo que se conoce en este momento y nada más. `cuenta` es la de la venta dada ya por cerrada.
 * `monto: null` = se resolvió sin cifra; si después llega un cobro, la venta vuelve a deber.
 */
export function decidirResolucion(
  cuenta: Cuenta,
  declarado: number | null
): { tipo: 'NADA' } | { tipo: 'ASENTAR'; monto: number | null } {
  if (cuenta.porDevolver === 0) return { tipo: 'NADA' };
  return { tipo: 'ASENTAR', monto: cuenta.porDevolver ?? declarado };
}

/**
 * Lo devuelto en caja que, con el cobro ya asentado, pasa a ser reembolso de la orden (así lo ve el panel): hasta lo
 * cobrado, partiendo la devolución que no quepa entera (el resto queda pendiente), y nunca lo que el gerente todavía no
 * registra. Montos en centavos.
 */
export function espejosPendientes<T extends DevolucionAsentada>(
  orden: OrdenConDinero | null | undefined,
  devoluciones: T[]
): { devolucion: T; monto: number }[] {
  if (!orden || CON_BOLETOS.includes(orden.status) || !cobroAsentado(orden.payment)) return [];
  const ya = loComprometido(orden.refunds);
  let libre = enCentavos(orden.payment!.amount) - ya.devuelto - ya.enCurso;
  return devoluciones.flatMap((devolucion) => {
    const monto = devolucion.porRegistrar ? 0 : Math.min(sinEspejo(devolucion), libre);
    if (monto <= 0) return [];
    libre -= monto;
    return [{ devolucion, monto }];
  });
}

/** La orden sin boletos cuyo cobro ya se devolvió entero se cierra (cancelada, con su fecha y sus lugares libres). */
export function tocaCerrarOrden(
  orden: (OrdenConDinero & { refundedAt?: unknown }) | null | undefined,
  cuenta: Cuenta
) {
  if (!orden || !(ESTADOS_SIN_BOLETOS as readonly string[]).includes(orden.status)) return false;
  if (orden.status === 'CANCELLED' && orden.refundedAt) return false;
  return (
    cuenta.asentado != null &&
    cuenta.devuelto > 0 &&
    cuenta.porDevolver === 0 &&
    cuenta.porRegistrar === 0
  );
}

/** Una venta, para el cajón. */
export type VentaDelCajon = {
  clave: string;
  /** El turno que la cobró. */
  turno: string | null;
  /** Efectivo que entró con ella, en centavos. */
  efectivo: number;
  vendida: boolean;
  /** Reembolsado fuera de la caja (anulación o panel), sin contar los espejos de caja. */
  devueltoFuera?: number;
};

/**
 * Movimientos de efectivo de un turno: entró lo que cobró en efectivo (con boletos o sin ellos) y salió lo que devolvió
 * del cajón. Cada venta entra una sola vez, en el turno que la cobró.
 */
export function efectivoDelTurno(
  sessionId: string,
  ventas: VentaDelCajon[],
  devoluciones: { sessionId?: string | null; delCajon?: unknown }[]
) {
  let conBoletos = 0;
  let sinBoleto = 0;
  const contadasSinBoleto: string[] = [];
  const vistas = new Set<string>();
  for (const v of ventas) {
    if (v.turno !== sessionId || vistas.has(v.clave)) continue;
    vistas.add(v.clave);
    if (v.vendida) {
      conBoletos += v.efectivo;
      continue;
    }
    const entra = Math.max(0, v.efectivo - (v.devueltoFuera ?? 0));
    if (!entra) continue;
    sinBoleto += entra;
    contadasSinBoleto.push(v.clave);
  }
  const devuelto = sumar(
    devoluciones.filter((d) => d.sessionId === sessionId),
    (d) => d.delCajon
  );
  return { conBoletos, sinBoleto, devuelto, contadasSinBoleto };
}
