/**
 * El cobro con terminal en dos pasos (sistema único, maqueta aprobada el 25-12-2026).
 *
 * a) «Confirmar total» aparta, ensaya y congela la venta. b) «Cobra $X en la terminal»: «Ya cobré» o «No pasó».
 * La verdad de cada venta vive en el servidor (`/taquilla/ventas`, 26-12-2026): tras «Ya cobré» se anota y se cobra con
 * la misma clave, y es él quien decide si ya no puede salir. Aquí queda lo que hay que reenviar mientras no conteste.
 * Sin React ni navegador: el almacén y las llamadas llegan de fuera.
 */
import type { CheckoutConflict, PendingRefund } from '@boletera/shared';

export type EstadoCongelada =
  /** La cifra está en pantalla y todavía no se sabe si la tarjeta pasó. */
  | 'EN_TERMINAL'
  /** «Ya cobré»: falta que el servidor confirme la venta. */
  | 'COBRADA'
  /** Anotada para el gerente: la caja sigue vendiendo y se reintenta con la misma venta. */
  | 'PENDIENTE'
  /** Cobrada y sin boletos posibles: hay que devolver. */
  | 'SIN_BOLETO'
  /** Devuelta, con su referencia. Se conserva para subirla al servidor. */
  | 'DEVUELTA';

/** Lo que se manda a `/taquilla/checkout`, tal cual se confirmó. No lleva PIN ni datos de la tarjeta. */
export type CobroCongelado = {
  clientSaleId?: string;
  eventId: string;
  offerId: string;
  quantity?: number;
  seatIds?: string[];
  holdIds?: string[];
  sessionId: string;
  terminalId: string;
  [dato: string]: unknown;
};

export type VentaCongelada = {
  /** Clave de la venta con la que se congeló: no cambia aunque el registro tenga que usar otra. */
  id: string;
  estado: EstadoCongelada;
  creada: string;
  cobro: CobroCongelado;
  /** La cifra ensayada y lo que de ella va a la terminal. */
  total: number;
  tarjeta: number;
  moneda: string;
  /** Mixto: lo que entra en efectivo y su cambio. */
  efectivo?: { importe: number; recibido: number; cambio: number };
  /** `CASH` solo en las filas que el corte trae del servidor. */
  forma: 'CARD' | 'MIXED' | 'CASH';
  /** Lo que se enseña aunque la caja ya no tenga cargada la función. */
  evento: string;
  lugares: string;
  cartel?: string;
  boletos: number;
  desglose?: {
    zona: string;
    precio: number;
    filas: { numero: string; texto: string }[];
    cuentas: { label: string; amount: number }[];
  };
  holdExpiraEn?: number;
  /** El servidor ya la tiene anotada. */
  conocida?: boolean;
  /** La devolución ya consta en el servidor. */
  subida?: boolean;
  /** Ya salió anotada en un corte cerrado con gerente: no detiene el siguiente. */
  enCorte?: boolean;
  /** El servidor no sabe cuánto se cobró: `total` va en cero y se dice «por confirmar». */
  porConfirmar?: boolean;
  /** Hay un cobro enviado que todavía no contesta; si la pestaña se cerró a medias, así se queda. */
  enVuelo?: boolean;
  /** Un cobro enviado quedó sin respuesta: antes de devolver hay que preguntar al servidor por su clave. */
  incierta?: boolean;
  /** «Lo resuelve el gerente»: deja de tapar la caja y se sigue avisando hasta que salga en un corte. */
  apartadaAlGerente?: boolean;
  /** Se leyó del aparato al volver: antes de cualquier cosa se pregunta si el cobro pasó. */
  recuperada?: boolean;
  /** Por qué no subió; con esto aparece «Anotar para el gerente». */
  fallo?: string;
  referencia?: string;
  /** Sin referencia: el porqué. Queda marcada para el gerente. */
  motivo?: string;
  paraGerente?: boolean;
  referenciaDevolucion?: string;
  /** Llave de la devolución: se guarda antes de enviar y se repite en cada reintento. */
  devolucionId?: string;
  /** La parte de tarjeta se devolvió en efectivo, del cajón. */
  tarjetaEnEfectivo?: boolean;
  /** El turno en que se devolvió. */
  devueltaEnTurno?: string;
  /** El servidor ya la tiene como devuelta «por registrar»: falta que un gerente la registre. */
  porRegistrar?: boolean;
  /** Solo en la lista del corte: el dinero ya salió y falta registrarlo. */
  yaDevuelta?: boolean;
};

export const PREFIJO = 'bt.taquilla.congelada.';

export type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export const DEVOLUCION_SIN_GUARDAR =
  'No se pudo guardar la devolución. Avisa a tu gerente antes de cerrar el turno.';

/** Devoluciones en efectivo que este equipo no pudo guardar: la pantalla «Devuelve» lo dice. */
const sinGuardar = new Set<string>();
export const marcarSinGuardar = (id: string) => void sinGuardar.add(id);
export const noSeGuardo = (id: string) => sinGuardar.has(id);

/** Una llave por venta: dos pestañas no se pisan. `false` = no se pudo escribir en el aparato. */
export function guardarCongelada(almacen: Almacen, v: VentaCongelada): boolean {
  try {
    almacen.setItem(PREFIJO + v.id, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export function borrarCongelada(almacen: Almacen, id: string): void {
  try {
    almacen.removeItem(PREFIJO + id);
  } catch {
    // Sin permiso de escritura tampoco había nada guardado.
  }
}

function esCongelada(v: unknown): v is VentaCongelada {
  const x = v as Partial<VentaCongelada> | null;
  return Boolean(
    x &&
    typeof x.id === 'string' &&
    typeof x.estado === 'string' &&
    typeof x.total === 'number' &&
    x.cobro &&
    typeof x.cobro.offerId === 'string'
  );
}

/** Lo guardado, de la más vieja a la más nueva; un dato dañado se ignora. `null` = el aparato no se pudo leer. */
export function leerCongeladas(almacen: Almacen): VentaCongelada[] | null {
  const lista: VentaCongelada[] = [];
  try {
    for (let i = 0; i < almacen.length; i++) {
      const llave = almacen.key(i);
      if (!llave?.startsWith(PREFIJO)) continue;
      const crudo = almacen.getItem(llave);
      try {
        const v: unknown = JSON.parse(crudo ?? 'null');
        if (esCongelada(v)) lista.push(v);
      } catch {
        // Dañado: no rompe la caja.
      }
    }
  } catch {
    return null;
  }
  return lista.sort((a, b) => a.creada.localeCompare(b.creada));
}

export const listarCongeladas = (almacen: Almacen): VentaCongelada[] =>
  leerCongeladas(almacen) ?? [];

export const leerCongelada = (almacen: Almacen, id: string): VentaCongelada | null =>
  listarCongeladas(almacen).find((v) => v.id === id) ?? null;

/** Mientras la tarjeta esté por responder o el registro por confirmar, la venta no se puede cambiar. */
export const congelaLaCaja = (v: VentaCongelada): boolean =>
  v.estado === 'EN_TERMINAL' || v.estado === 'COBRADA';

export const yaCobrada = (v: VentaCongelada): VentaCongelada => ({
  ...v,
  estado: 'COBRADA',
  fallo: undefined,
});

export const sinSubir = (v: VentaCongelada, porque: string): VentaCongelada => ({
  ...v,
  estado: v.estado === 'PENDIENTE' ? 'PENDIENTE' : 'COBRADA',
  fallo: porque,
});

export const sinBoleto = (v: VentaCongelada, porque: string): VentaCongelada => ({
  ...v,
  estado: 'SIN_BOLETO',
  fallo: porque,
});

/** La tercera salida solo existe sin red o cuando el registro ya falló después de «Ya cobré». */
export const puedeAnotar = (v: VentaCongelada, conRed: boolean): boolean =>
  v.estado === 'COBRADA' && (!conRed || Boolean(v.fallo));

/** Pide la referencia de la terminal o, si no la hay, el motivo. `null` = falta una de las dos. */
export function anotada(
  v: VentaCongelada,
  referencia: string,
  motivo: string
): VentaCongelada | null {
  const ref = referencia.trim().slice(0, 120);
  const porque = motivo.trim().slice(0, 200);
  if (!ref && !porque) return null;
  return {
    ...v,
    estado: 'PENDIENTE',
    // Se vuelve a anotar, ya con su referencia o su motivo.
    conocida: false,
    referencia: ref || undefined,
    motivo: ref ? undefined : porque,
    paraGerente: !ref,
  };
}

/** Un cobro enviado y sin respuesta: pudo quedar vendido. */
export const sinSaber = (v: VentaCongelada): boolean => Boolean(v.enVuelo || v.incierta);

/**
 * «Marcar devuelto» exige la referencia de la devolución en la terminal (salvo que se haya devuelto en efectivo) y que no
 * quede un envío sin respuesta; en una anotada, además detiene el reintento.
 */
export function devuelta(v: VentaCongelada, referencia: string): VentaCongelada | null {
  const ref = referencia.trim().slice(0, 120);
  if (v.estado !== 'SIN_BOLETO' && v.estado !== 'PENDIENTE') return null;
  if ((!ref && !v.tarjetaEnEfectivo) || sinSaber(v)) return null;
  return { ...v, estado: 'DEVUELTA', referenciaDevolucion: ref || undefined };
}

/**
 * Lo que se asienta en el servidor. Un mixto son dos devoluciones, cada una con su llave: el efectivo, que sale del cajón,
 * y la tarjeta.
 */
export function partesDeDevolucion(v: VentaCongelada) {
  const llave = v.devolucionId ?? v.id;
  // Todo en efectivo: sale del cajón y no lleva referencia de terminal.
  if (v.forma === 'CASH') return [{ devolucionId: llave, monto: v.total, delCajon: true }];
  const tarjeta = {
    devolucionId: llave,
    monto: v.tarjeta,
    delCajon: Boolean(v.tarjetaEnEfectivo),
    referencia: v.referenciaDevolucion,
  };
  const efectivo = v.efectivo?.importe ?? 0;
  if (efectivo <= 0) return [tarjeta];
  // Cómo se cobró la mixta: solo se usa si todavía no está anotado.
  const cobro = v.tarjeta > 0 ? { cobroEfectivo: efectivo, cobroTarjeta: v.tarjeta } : {};
  return [
    { devolucionId: `${llave}-efectivo`, monto: efectivo, delCajon: true, ...cobro },
    { ...tarjeta, ...cobro },
  ];
}

/**
 * El servidor todavía tiene `resto` por devolver (la terminal cobró de más, o falta una parte): vuelve a «por devolver»
 * con esa cifra y sin llave, porque la siguiente es otra devolución. Las partes salen efectivo primero.
 */
export function conResto(v: VentaCongelada, resto: number): VentaCongelada {
  const tarjeta = v.forma === 'CASH' ? 0 : Math.min(v.tarjeta || resto, resto);
  const importe = Math.round((resto - tarjeta) * 100) / 100;
  return {
    ...v,
    estado: 'SIN_BOLETO',
    total: resto,
    tarjeta,
    efectivo: importe > 0 && v.efectivo ? { ...v.efectivo, importe } : undefined,
    devolucionId: undefined,
    referenciaDevolucion: undefined,
    tarjetaEnEfectivo: undefined,
    subida: false,
    enCorte: false,
  };
}

/** Lo que responde `/taquilla/sale-review` al preguntar por la clave de la venta. */
export type Consulta = 'SOLD' | 'PENDING' | 'RELEASE';

export function trasConsultar(
  v: VentaCongelada,
  decision: Consulta
): VentaCongelada | 'VENDIDA' | 'EN_PROCESO' {
  if (decision === 'SOLD') return 'VENDIDA';
  if (decision === 'PENDING') return 'EN_PROCESO';
  // Con «no hay venta vigente» el servidor la deja anulada: ya no puede registrarse.
  return { ...v, enVuelo: false, incierta: false, conocida: true };
}

/** Las anotadas que se reintentan solas mientras la caja atiende otra cosa. */
export const porReintentar = (lista: VentaCongelada[]): VentaCongelada[] =>
  lista.filter((v) => v.estado === 'PENDIENTE');

/**
 * Devueltas que el servidor todavía no sabe. Se suben solas y sin PIN: la de tarjeta con su referencia queda registrada;
 * lo demás, «por registrar» hasta que un gerente la registre.
 */
export const porSubirDevolucion = (lista: VentaCongelada[]): VentaCongelada[] =>
  lista.filter((v) => v.estado === 'DEVUELTA' && !v.subida && !v.porRegistrar && !v.enCorte);

/** Lo que «Lo resuelve el gerente» apartó y sigue sin devolverse: se avisa también después del corte. */
export const apartadasAlGerente = (lista: VentaCongelada[]): string[] =>
  lista.filter((v) => v.apartadaAlGerente && v.estado !== 'DEVUELTA').map(idDeDevolucion);

export const PORQUE_OTRO_CAJERO =
  'La cobró otro cajero: se registra cuando vuelva a entrar, o resuélvela con el gerente.';

const PREFIJO_DEVOLUCION = 'congelada:';
export const idDeDevolucion = (v: { id: string }): string => PREFIJO_DEVOLUCION + v.id;
export const esDevolucionDeCaja = (id: string): boolean => id.startsWith(PREFIJO_DEVOLUCION);

/** «Cobrado sin boleto» entra a las devoluciones pendientes de la caja, la tarjeta y el efectivo del mixto. */
export function devolucionDe(v: VentaCongelada, ahora: string): PendingRefund {
  const efectivo = v.forma === 'CASH' ? v.total : (v.efectivo?.importe ?? 0);
  return {
    id: idDeDevolucion(v),
    publicId: null,
    amount: Math.round((v.tarjeta + efectivo) * 100) / 100,
    cash: efectivo,
    card: v.tarjeta,
    currency: v.moneda,
    origin: 'SERVER',
    reference: v.referencia ?? v.id,
    createdAt: ahora,
  };
}

/**
 * El servidor rechazó una venta ya cobrada: queda como cobrada sin boleto para que su devolución se anote, la del cajón y
 * la de la terminal; el corte la cuenta hasta entonces.
 */
export function congeladaDeDevolucion(
  d: Pick<PendingRefund, 'amount' | 'cash' | 'card' | 'currency' | 'createdAt'>,
  venta: {
    cobro: CobroCongelado & { clientSaleId: string };
    evento: string;
    lugares: string;
    boletos: number;
    recibido?: number;
    cambio?: number;
    /** `false`: el servidor no guardó nada con esta clave; se anota al devolver. */
    conocida?: boolean;
  }
): VentaCongelada {
  return {
    id: venta.cobro.clientSaleId,
    estado: 'SIN_BOLETO',
    creada: d.createdAt,
    cobro: venta.cobro,
    total: d.amount,
    tarjeta: d.card,
    moneda: d.currency,
    efectivo:
      d.cash > 0
        ? { importe: d.cash, recibido: venta.recibido ?? d.cash, cambio: venta.cambio ?? 0 }
        : undefined,
    forma: d.card <= 0 ? 'CASH' : d.cash > 0 ? 'MIXED' : 'CARD',
    evento: venta.evento,
    lugares: venta.lugares,
    boletos: venta.boletos,
    conocida: venta.conocida ?? true,
  };
}

const EN_PALABRAS: Record<EstadoCongelada, string> = {
  EN_TERMINAL: 'Sin respuesta sobre la terminal: revisa si cobró',
  COBRADA: 'Cobrada, sin registrar',
  PENDIENTE: 'Pendiente de registrar',
  SIN_BOLETO: 'Cobrado sin boleto: por devolver',
  DEVUELTA: 'Devuelta',
};

/** Lo que detiene el corte: lo sin resolver que no salió ya anotado en uno. Lo devuelto no detiene nada. */
export const porResolverEnCorte = (lista: VentaCongelada[]): VentaCongelada[] =>
  lista.filter((v) => !v.enCorte && v.estado !== 'DEVUELTA');

/** Lo devuelto en la terminal: sale dicho en el corte, sin PIN. */
export const devueltasDeCorte = (lista: VentaCongelada[]): VentaCongelada[] =>
  lista.filter((v) => !v.enCorte && v.estado === 'DEVUELTA');

export function textoDeCorte(v: VentaCongelada): string {
  return [
    v.yaDevuelta ? '' : EN_PALABRAS[v.estado],
    v.porConfirmar ? 'monto por confirmar' : '',
    v.referencia ? `ref. de terminal ${v.referencia}` : v.forma === 'CASH' ? '' : 'sin referencia',
    v.motivo,
    v.referenciaDevolucion ? `devolución ref. ${v.referenciaDevolucion}` : '',
    v.tarjetaEnEfectivo ? 'devuelta en efectivo del cajón' : '',
    v.fallo,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** La venta como la guarda el corte cerrado con gerente (`pendientes` de `/taquilla/session/end`). */
export function filaDeCorte(v: VentaCongelada) {
  const texto = (dato: unknown) => (typeof dato === 'string' && dato ? dato : undefined);
  return {
    vendedorId: texto(v.cobro.cashierId),
    clientSaleId: texto(v.cobro.clientSaleId) ?? v.id,
    total: v.total,
    forma: v.forma,
    creada: v.creada,
    cliente: texto(v.cobro.buyerName) ?? texto(v.cobro.buyerEmail),
    detalle: `${v.evento} · ${v.lugares}`,
    razon: textoDeCorte(v),
  };
}

/** Una venta como la devuelve el servidor (`GET /taquilla/ventas`). */
export type FilaDelServidor = {
  clientSaleId: string;
  estado: 'REGISTRADA' | 'SIN_REGISTRAR' | 'POR_DEVOLVER' | 'DEVUELTA' | 'ANULADA';
  monto: number | null;
  /** Lo que falta devolver según el servidor. `null` = por confirmar; en una venta sin cerrar va en cero. */
  porDevolver?: number | null;
  /** Lo devuelto sin conexión que un gerente todavía no registra. */
  porRegistrar?: number;
  /** La caja declaró que no cobró nada: no detiene el corte. */
  sinCobro?: boolean;
  moneda: string;
  forma: string;
  referencia: string | null;
  motivo: string | null;
  terminalId: string | null;
  sessionId: string | null;
  cashierId: string | null;
  creada: string;
};

const SIN_CERRAR: ReadonlySet<FilaDelServidor['estado']> = new Set([
  'SIN_REGISTRAR',
  'POR_DEVOLVER',
  'ANULADA',
]);

/**
 * Lo que detiene el corte: las ventas del turno que el servidor tiene sin registrar o sin devolver, y las de este
 * aparato que todavía no conoce. Lo que el servidor da por vendido, devuelto o sin cobro ya no detiene nada. `enCola`:
 * las ventas sin red de la caja, que el corte ya trata aparte.
 */
export function pendientesDelCorte(
  locales: VentaCongelada[],
  filas: FilaDelServidor[],
  enCola: readonly string[] = []
): VentaCongelada[] {
  const claveDe = (v: VentaCongelada) => v.cobro.clientSaleId ?? v.id;
  const deAqui = new Map(locales.map((v) => [claveDe(v), v]));
  const conocidas = new Set(filas.map((f) => f.clientSaleId));
  const aparte = new Set(enCola);
  const delServidor = filas
    .filter((f) => SIN_CERRAR.has(f.estado) && !f.sinCobro)
    .filter((f) => deAqui.has(f.clientSaleId) || !aparte.has(f.clientSaleId))
    .map((f): VentaCongelada => {
      const mia = deAqui.get(f.clientSaleId);
      const estado = f.estado === 'SIN_REGISTRAR' ? 'PENDIENTE' : 'SIN_BOLETO';
      const resto = estado === 'SIN_BOLETO' ? f.porDevolver : null;
      // Ya se devolvió todo y falta registrarlo: no se vuelve a pedir el dinero.
      const soloRegistrar = Boolean(f.porRegistrar) && f.porDevolver === 0;
      if (mia) {
        if (soloRegistrar) return porRegistrarDe(mia, true);
        if (mia.estado === 'DEVUELTA') return porRegistrarDe(mia, false);
        return resto && resto < mia.total
          ? conResto(mia, resto)
          : { ...mia, estado, enCorte: false };
      }
      const monto = soloRegistrar ? f.porRegistrar! : (resto ?? f.monto ?? 0);
      return {
        id: f.clientSaleId,
        estado,
        creada: f.creada,
        total: monto,
        porConfirmar: !soloRegistrar && resto == null && f.monto == null,
        ...(soloRegistrar ? { porRegistrar: true, yaDevuelta: true } : {}),
        tarjeta: f.forma === 'CASH' ? 0 : monto,
        moneda: f.moneda,
        forma: f.forma === 'MIXED' ? 'MIXED' : f.forma === 'CASH' ? 'CASH' : 'CARD',
        evento: 'Venta anotada',
        lugares: 'Venta anotada',
        boletos: 0,
        referencia: f.referencia ?? undefined,
        fallo: soloRegistrar ? PORQUE_POR_REGISTRAR : (f.motivo ?? undefined),
        cobro: {
          clientSaleId: f.clientSaleId,
          eventId: '',
          offerId: '',
          sessionId: f.sessionId ?? '',
          terminalId: f.terminalId ?? '',
          cashierId: f.cashierId ?? undefined,
        },
      };
    });
  const soloDeAqui = porResolverEnCorte(locales).filter((v) => !conocidas.has(claveDe(v)));
  // Devueltas que el servidor no tiene (no se pudieron subir): las registra un gerente.
  const sinSubir = devueltasDeCorte(locales)
    .filter((v) => !v.subida && !conocidas.has(claveDe(v)))
    .map((v) => porRegistrarDe(v, false));
  return [...delServidor, ...soloDeAqui, ...sinSubir];
}

const PORQUE_POR_REGISTRAR = 'Devuelta en la terminal; falta registrar la devolución.';

const porRegistrarDe = (v: VentaCongelada, enServidor: boolean): VentaCongelada => ({
  ...v,
  estado: 'SIN_BOLETO',
  fallo: PORQUE_POR_REGISTRAR,
  yaDevuelta: true,
  porRegistrar: enServidor,
  enCorte: false,
});

/** El API guarda hasta 200 ventas por corte. */
export const TOPE_FILAS_DE_CORTE = 200;

/**
 * Lo que va a `/taquilla/session/end` cuando el gerente cierra con pendientes: las de la terminal primero, así el tope
 * no las deja fuera. `null` = esa lista no se pudo leer. `anotadas`: las que dejan de detener el siguiente corte.
 */
export function cierreConTerminal<C>(terminal: VentaCongelada[] | null, cola: C[] | null) {
  const propias = porResolverEnCorte(terminal ?? []);
  const filas = propias.map(filaDeCorte);
  const dichas = new Set(filas.map((f) => f.clientSaleId));
  const deLaCola = (cola ?? []).filter(
    (c) => !dichas.has((c as { clientSaleId?: string }).clientSaleId ?? '')
  );
  return {
    pendientes: [...filas, ...deLaCola].slice(0, TOPE_FILAS_DE_CORTE),
    sinLeer: terminal === null || cola === null,
    // Lo dicho en este corte no vuelve a detener el siguiente: el servidor ya lo sabe o queda en el reporte.
    anotadas: propias.slice(0, TOPE_FILAS_DE_CORTE).map((v) => v.id),
  };
}

/**
 * Con el turno ya cerrado, lo que quedó dicho en el corte se marca (releyendo antes) y no vuelve a detener otro. Devuelve
 * las devueltas: solo a esas se les quita el aviso, lo cobrado sin boleto se sigue pudiendo devolver.
 */
export function trasElCorte(almacen: Almacen, ids: string[]): string[] {
  return ids.filter((id) => {
    const v = leerCongelada(almacen, id);
    if (!v || !guardarCongelada(almacen, { ...v, enCorte: true })) return false;
    return v.estado === 'DEVUELTA';
  });
}

export function avisoDeTerminal(
  lista: VentaCongelada[],
  dinero: (n: number) => string,
  conVenta: boolean
): string | null {
  if (!lista.length) return null;
  const total = Math.round(lista.reduce((s, v) => s + v.total, 0) * 100) / 100;
  const cuantos = lista.length === 1 ? '1 cobro' : `${lista.length} cobros`;
  const salida = conVenta ? 'Resuélvelo en Venta.' : 'El corte se cierra con el PIN de gerente.';
  return `La terminal tiene ${cuantos} sin registrar por ${dinero(total)}. ${salida}`;
}

/** Efectivo de un mixto sin registrar: está en el cajón y no entra en el esperado. */
export const efectivoDeTerminal = (lista: VentaCongelada[]): number =>
  Math.round(
    lista.reduce(
      (s, v) => s + (v.estado === 'DEVUELTA' || v.yaDevuelta ? 0 : (v.efectivo?.importe ?? 0)),
      0
    ) * 100
  ) / 100;

const CANDADO = 'bt.taquilla.candado.';
export const CANDADO_VIVE_MS = 90_000;

/** Candado de respaldo (sin `navigator.locks`): con dueño y fecha; uno abandonado se puede tomar. */
export function tomarRespaldo(almacen: Almacen, id: string, dueno: string, ahora: number): boolean {
  try {
    const actual = JSON.parse(almacen.getItem(CANDADO + id) ?? 'null') as {
      dueno?: string;
      ts?: number;
    } | null;
    if (actual && actual.dueno !== dueno && ahora - Number(actual.ts) < CANDADO_VIVE_MS) {
      return false;
    }
    almacen.setItem(CANDADO + id, JSON.stringify({ dueno, ts: ahora }));
    const quedo = JSON.parse(almacen.getItem(CANDADO + id) ?? 'null') as { dueno?: string } | null;
    return quedo?.dueno === dueno;
  } catch {
    // Sin poder escribir no hay candado: otra pestaña podría tener la venta.
    return false;
  }
}

export function soltarRespaldo(almacen: Almacen, id: string, dueno: string): void {
  try {
    const actual = JSON.parse(almacen.getItem(CANDADO + id) ?? 'null') as { dueno?: string } | null;
    if (actual?.dueno === dueno) almacen.removeItem(CANDADO + id);
  } catch {
    // Vence solo.
  }
}

/** Sin respuesta en este tiempo se trata como sin red: aparecen «Reintentar» y «Anotar». */
export const TOPE_SIN_RESPUESTA_MS = 15_000;
export const SIN_RESPUESTA = 'No hubo respuesta.';
/** Una falla interna se dice como falta de respuesta, y un PIN equivocado dice que es el PIN. */
export const textoDeFalla = (status: number | undefined, mensaje: string, texto: string) => {
  if (status != null && status >= 500) return SIN_RESPUESTA;
  return status === 403 && /\bPIN\b/.test(mensaje) ? mensaje : texto;
};

/** Con tope de verdad: al vencer se aborta la petición (`senal`), además de dejar de esperarla. */
export function conTope<T>(
  pedir: (senal: AbortSignal) => Promise<T>,
  ms: number = TOPE_SIN_RESPUESTA_MS
): Promise<T> {
  const control = new AbortController();
  return new Promise<T>((listo, mal) => {
    const reloj = setTimeout(() => {
      control.abort();
      mal(new Error(SIN_RESPUESTA));
    }, ms);
    pedir(control.signal).then(
      (v) => {
        clearTimeout(reloj);
        listo(v);
      },
      (e: unknown) => {
        clearTimeout(reloj);
        mal(e);
      }
    );
  });
}

export type Respuesta =
  /** Devolución que abre el servidor (la orden existe): la pantalla «Devuelve» de siempre. */
  | { kind: 'DEVOLUCION'; refundAmount: number; publicId: string | null }
  /** La terminal cobró y no habrá boletos. */
  | { kind: 'SIN_BOLETO'; porque: string }
  /** El servidor ya la tiene como devuelta. */
  | { kind: 'DEVUELTA' }
  /** La orden existe y sigue en proceso: se espera. */
  | { kind: 'EN_PROCESO'; porque: string }
  /** No se sabe o no se pudo: se reintenta con la misma venta o se anota. */
  | { kind: 'NO_SUBIO'; porque: string };

export type FallaDeCobro = {
  conflicto?: CheckoutConflict | null;
  status?: number;
  code?: string;
  /** El mensaje tal cual llegó (con él se clasifica). */
  mensaje: string;
  /** El mismo, dicho para el cajero. */
  texto?: string;
};

/** Con estos el servidor dice que esa venta ya no se registra: no queda duda de si salieron boletos. */
const CERRADAS = new Set(['VENTA_ANULADA', 'VENTA_POR_DEVOLVER', 'VENTA_DEVUELTA']);

/** Qué hacer con un registro que falló teniendo la terminal ya cobrada. La clave de la venta no cambia nunca. */
export function leerFalla(f: FallaDeCobro): Respuesta {
  const c = f.conflicto;
  const dicho = f.texto ?? f.mensaje;
  if (f.code === 'VENTA_DEVUELTA') return { kind: 'DEVUELTA' };
  if (f.code && CERRADAS.has(f.code)) return { kind: 'SIN_BOLETO', porque: dicho };
  if (c?.kind === 'REFUND_REQUIRED') {
    return { kind: 'DEVOLUCION', refundAmount: c.refundAmount, publicId: c.publicId ?? null };
  }
  if (c?.kind === 'TOTAL_CHANGED') {
    return { kind: 'SIN_BOLETO', porque: 'El total cambió después de cobrar en la terminal.' };
  }
  if (c?.kind === 'ORDER_PENDING') {
    return { kind: 'EN_PROCESO', porque: 'La venta sigue en proceso.' };
  }
  if (c?.kind === 'ORDER_FAILED') {
    return { kind: 'SIN_BOLETO', porque: 'La venta se cerró sin emitir boletos.' };
  }
  // Sin texto no habría «Anotar» (pide que el registro haya fallado).
  return { kind: 'NO_SUBIO', porque: dicho || SIN_RESPUESTA };
}

export type Puertas<R> = {
  /** «La terminal ya cobró», al servidor, antes del cobro. */
  anotar: (v: VentaCongelada, senal: AbortSignal) => Promise<unknown>;
  cobrar: (cobro: CobroCongelado, senal: AbortSignal) => Promise<R>;
  soltar: (holdIds: string[]) => Promise<unknown>;
  falla: (error: unknown) => FallaDeCobro;
  /** El cajero de ESTA sesión. */
  cajero: () => string | null;
  conRed: () => boolean;
  /** `false` = no se pudo escribir en el aparato. */
  guardar: (v: VentaCongelada) => boolean;
  topeMs?: number;
};

export type Registro<R> =
  | { kind: 'VENDIDA'; v: VentaCongelada; respuesta: R }
  | { kind: 'DEVOLUCION'; v: VentaCongelada; refundAmount: number; publicId: string | null }
  | { kind: 'SIN_BOLETO'; v: VentaCongelada }
  | { kind: 'DEVUELTA'; v: VentaCongelada }
  | { kind: 'NO_SUBIO'; v: VentaCongelada };

export const SIN_CONEXION = 'Sin conexión.';
export const NO_SE_GUARDO = 'No se pudo guardar en este equipo y no se envió.';

/** ¿El servidor dijo qué pasó con este envío? Sin respuesta, cortado o con 5xx, pudo quedar vendido. */
export function contesto(f: FallaDeCobro): boolean {
  if (f.conflicto) return true;
  return f.status != null && f.status >= 400 && f.status < 500 && f.status !== 408;
}

/** La venta después de un envío que no salió bien: si queda en duda, hay que preguntar antes de devolver. */
function trasElEnvio(v: VentaCongelada, f: FallaDeCobro): VentaCongelada {
  const clase = f.conflicto?.kind;
  const cerrada = Boolean(f.code && CERRADAS.has(f.code));
  const incierta = cerrada
    ? false
    : !contesto(f) || clase === 'ORDER_PENDING'
      ? true
      : clase === 'ORDER_FAILED'
        ? false
        : v.incierta;
  return { ...v, enVuelo: false, incierta, ...(cerrada ? { conocida: true } : {}) };
}

/** Registra una venta que la terminal ya cobró, con lo congelado y nada de la pantalla: primero se anota, luego el cobro. */
export async function registrar<R>(v: VentaCongelada, p: Puertas<R>): Promise<Registro<R>> {
  // Solo la manda quien la cobró: con la sesión de otra persona el servidor la daría por perdida.
  if (p.cajero() !== v.cobro.cashierId) return queda(v, PORQUE_OTRO_CAJERO);
  if (!p.conRed()) return queda(v, SIN_CONEXION);
  const tope = p.topeMs ?? TOPE_SIN_RESPUESTA_MS;
  // Antes de enviar queda dicho en el aparato: si la pestaña se cierra a medias, consta que salió.
  let actual: VentaCongelada = { ...v, incierta: sinSaber(v), enVuelo: true };
  if (!p.guardar(actual)) return queda(v, NO_SE_GUARDO);
  // Si anotarla falla no se detiene nada: el cobro, con la misma clave, también la deja registrada.
  if (!actual.conocida) {
    const anotada = await conTope((senal) => p.anotar(actual, senal), tope).then(
      () => true,
      () => false
    );
    if (anotada) actual = { ...actual, conocida: true };
  }
  let r: Respuesta;
  try {
    const respuesta = await conTope((senal) => p.cobrar(actual.cobro, senal), tope);
    return { kind: 'VENDIDA', v: actual, respuesta };
  } catch (e) {
    const f = p.falla(e);
    actual = trasElEnvio(actual, f);
    r = leerFalla(f);
  }
  if (r.kind === 'DEVOLUCION') {
    return { kind: 'DEVOLUCION', v: actual, refundAmount: r.refundAmount, publicId: r.publicId };
  }
  if (r.kind === 'DEVUELTA') {
    const devuelta: VentaCongelada = { ...actual, estado: 'DEVUELTA', subida: true };
    p.guardar(devuelta);
    return { kind: 'DEVUELTA', v: devuelta };
  }
  if (r.kind === 'SIN_BOLETO') {
    const perdida = sinBoleto(actual, r.porque);
    p.guardar(perdida);
    // Sin boleto no tiene por qué seguir ocupando lugares.
    const holds = perdida.cobro.holdIds;
    if (holds?.length) void p.soltar(holds).catch(() => undefined);
    return { kind: 'SIN_BOLETO', v: perdida };
  }
  return queda(actual, r.porque);

  function queda(venta: VentaCongelada, porque: string): Registro<R> {
    const pendiente = sinSubir(venta, porque);
    p.guardar(pendiente);
    return { kind: 'NO_SUBIO', v: pendiente };
  }
}

/** Qué contestó el servidor al anotar una devolución. */
export function leerFallaDeDevolucion(
  f: FallaDeCobro
): 'PIDE_PIN' | 'VENDIDA' | 'EN_PROCESO' | 'SIN_RED' | 'RECHAZADA' {
  const conGerente = [
    'PIN_REQUERIDO',
    'MOTIVO_REQUERIDO',
    'PIN_GERENTE_REQUERIDO',
    'TURNO_CERRADO',
  ];
  if (conGerente.includes(f.code ?? '')) return 'PIDE_PIN';
  if (f.code === 'TRANSICION_INVALIDA') return 'VENDIDA';
  if (f.code === 'ORDER_PENDING' || f.code === 'SALE_SYNCING') return 'EN_PROCESO';
  // 404: un servidor todavía sin estas rutas. Se anota en el aparato y se sube después.
  if (!contesto(f) || f.status === 404) return 'SIN_RED';
  return 'RECHAZADA';
}
