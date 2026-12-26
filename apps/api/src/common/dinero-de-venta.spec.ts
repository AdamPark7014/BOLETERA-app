import {
  cuentaDeVenta,
  decidirDevolucion,
  decidirResolucion,
  efectivoDelTurno,
  enCentavos,
  esBonificacion,
  espejosPendientes,
  estadoDeVenta,
  porDevolverPorForma,
  porReembolsar,
  repartoDelCobro,
  tocaCerrarOrden,
  type DevolucionAsentada,
  type EstadoDeVenta,
  type ReembolsoDeDinero,
  type VentaDelCajon,
} from './dinero-de-venta';

/**
 * Tabla de casos del «dinero manda» (26-12-2026). Un servidor de juguete aplica las operaciones con las mismas funciones
 * que la caja, el panel y la lista, en cualquier orden. Propiedad: con todos los cobros llegados, lo devuelto nunca supera
 * lo cobrado y «por devolver» es cobrado − devuelto, sin negativos.
 */
type Orden = {
  status: string;
  totalAmount: number;
  refundedAt: Date | null;
  payment: { amount: number; status: string } | null;
  refunds: ReembolsoDeDinero[];
};
type Venta = { monto: number | null; sinCobro: boolean; cerradaEn: Date | null; cerradaPor: string | null };

type Op =
  | { t: 'A'; monto?: number | null }
  | { t: 'R' }
  | { t: 'X' }
  | { t: 'M'; sinCobro?: boolean }
  | { t: 'D'; monto?: number; llave?: string }
  | { t: 'I' }
  | { t: 'P'; monto?: number; pendiente?: boolean }
  | { t: 'C'; monto?: number }
  | { t: 'Q' };

const PRECIO = 3000;

function servidor(conOrden: boolean) {
  let orden: Orden | null = conOrden
    ? { status: 'PENDING', totalAmount: PRECIO, refundedAt: null, payment: null, refunds: [] }
    : null;
  let venta: Venta | null = null;
  const devoluciones: (DevolucionAsentada & { llave: string })[] = [];
  let ultimaLlave = 'sin-devolucion';
  let n = 0;

  const vendida = () => orden?.status === 'COMPLETED' || orden?.status === 'PARTIALLY_REFUNDED';
  const cuenta = (cerrada?: Venta | null) =>
    cuentaDeVenta({ orden, venta: cerrada === undefined ? venta : cerrada, devoluciones });
  const estado = (): EstadoDeVenta => estadoDeVenta(cuenta(), orden, venta, devoluciones);
  const cerrar = (por: string) => {
    if (venta && !venta.cerradaEn) {
      venta.cerradaEn = new Date();
      venta.cerradaPor = por;
    }
  };
  const nuevaVenta = (monto: number | null, sinCobro = false): Venta => ({
    monto,
    sinCobro,
    cerradaEn: null,
    cerradaPor: null,
  });

  function saldar() {
    if (!orden) return;
    for (const { devolucion: d, monto } of espejosPendientes(orden, devoluciones)) {
      const id = `r${++n}`;
      orden.refunds.push({ id, amount: monto / 100, status: 'COMPLETED' });
      d.refundId = id;
      d.espejado = (enCentavos(d.espejado ?? 0) + monto) / 100;
    }
    if (tocaCerrarOrden(orden, cuenta())) {
      orden.status = 'CANCELLED';
      orden.refundedAt = new Date();
    }
  }

  function devolver(llave: string, monto?: number): string {
    if (orden?.status === 'PENDING') return 'ORDER_PENDING';
    if (vendida()) return 'TRANSICION_INVALIDA';
    if (!venta && !orden && monto == null) return 'MONTO_INVALIDO';
    const declarada = !venta && !orden ? nuevaVenta(monto!) : null;
    const c = cuentaDeVenta({ orden, venta: venta ?? declarada, devoluciones });
    const d = decidirDevolucion(c, devoluciones, {
      llave,
      monto: monto == null ? null : enCentavos(monto),
      delCajon: true,
      forma: 'CASH',
    });
    if (d.tipo !== 'ASENTAR') return d.tipo;
    if (c.enCurso) return 'REEMBOLSO_EN_CURSO';
    venta ??= declarada ?? nuevaVenta(orden!.payment?.amount ?? orden!.totalAmount);
    if (venta.monto == null && !venta.sinCobro) venta.monto = d.monto / 100;
    cerrar('DEVOLUCION');
    devoluciones.push({ llave, monto: d.monto / 100, delCajon: d.delCajon / 100 });
    saldar();
    return 'ASENTADA';
  }

  function aplicar(op: Op): string {
    switch (op.t) {
      case 'A':
        venta ??= nuevaVenta(op.monto === undefined ? PRECIO : op.monto);
        return 'ok';
      case 'R': {
        if (venta?.cerradaEn || ['POR_DEVOLVER', 'ANULADA', 'DEVUELTA'].includes(estado())) {
          return `VENTA_${estado()}`;
        }
        if (orden && orden.status !== 'PENDING') return 'ya';
        orden = {
          status: 'COMPLETED',
          totalAmount: PRECIO,
          refundedAt: null,
          payment: { amount: PRECIO, status: 'COMPLETED' },
          refunds: orden?.refunds ?? [],
        };
        return 'ok';
      }
      case 'X':
        if (orden?.status === 'PENDING') orden.status = 'CANCELLED';
        return 'ok';
      case 'M': {
        aplicar({ t: 'X' });
        if (vendida() || orden?.status === 'REFUNDED') return 'SOLD';
        venta ??= op.sinCobro ? nuevaVenta(0, true) : nuevaVenta(orden ? PRECIO : null);
        cerrar('GERENTE');
        return 'ok';
      }
      case 'D':
        ultimaLlave = op.llave ?? `d${++n}`;
        return devolver(ultimaLlave, op.monto);
      case 'I': {
        const previa = devoluciones.find((d) => d.llave === ultimaLlave);
        return previa ? devolver(ultimaLlave, Number(previa.monto)) : 'sin-previa';
      }
      case 'P': {
        if (!orden) return 'SIN_ORDEN';
        saldar();
        if (!orden.payment) return 'SIN_COBRO';
        const conDeuda =
          ['CANCELLED', 'FAILED'].includes(orden.status) && (cuenta().porDevolver ?? 0) > 0;
        if (!['COMPLETED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND'].includes(orden.status) && !conDeuda) {
          return 'NO_REEMBOLSABLE';
        }
        const libre = porReembolsar(cuenta());
        const monto = op.monto == null ? libre : enCentavos(op.monto);
        if (libre <= 0 || monto > libre) return 'EXCEDE';
        orden.refunds.push({
          id: `p${++n}`,
          amount: monto / 100,
          status: op.pendiente ? 'PENDING' : 'COMPLETED',
        });
        const c = cuenta();
        if (!op.pendiente && c.devuelto >= c.asentado!) {
          if (orden.status === 'PENDING_REFUND' || orden.status === 'FAILED') {
            orden.status = 'CANCELLED';
          } else if (vendida()) orden.status = 'REFUNDED';
          orden.refundedAt ??= new Date();
        }
        return 'ok';
      }
      case 'C': {
        if (orden && (vendida() || orden.status === 'REFUNDED' || orden.payment)) return 'ya';
        orden ??= { status: 'PENDING', totalAmount: PRECIO, refundedAt: null, payment: null, refunds: [] };
        orden.payment = { amount: op.monto ?? PRECIO, status: 'COMPLETED' };
        orden.status = 'PENDING_REFUND';
        saldar();
        return 'ok';
      }
      case 'Q': {
        if (orden?.status === 'PENDING') return 'ORDER_PENDING';
        if (vendida() || orden?.status === 'REFUNDED') return 'SALE_REGISTERED';
        const declarado = venta?.monto == null ? null : enCentavos(venta.monto);
        const base = venta ?? nuevaVenta(null);
        const c = cuenta({ ...base, cerradaEn: new Date() });
        if (c.enCurso) return 'REEMBOLSO_EN_CURSO';
        venta = base;
        cerrar('DEVOLUCION');
        const r = decidirResolucion(c, declarado);
        if (r.tipo === 'ASENTAR') {
          devoluciones.push({ llave: `q${++n}`, monto: r.monto == null ? null : r.monto / 100 });
        }
        saldar();
        return 'ok';
      }
    }
  }

  return {
    aplicar,
    estado,
    cuenta,
    get orden() {
      return orden;
    },
    devoluciones,
  };
}

type Final = [porDevolver: number, devuelto: number, estado: EstadoDeVenta];
const caso = (ops: Op[], conOrden: boolean) => {
  const s = servidor(conOrden);
  const respuestas = ops.map((op) => s.aplicar(op));
  const c = s.cuenta();
  return {
    final: [(c.porDevolver ?? -1) / 100, c.devuelto / 100, s.estado()] as Final,
    respuestas,
    s,
  };
};

const A: Op = { t: 'A' };
const X: Op = { t: 'X' };
const C: Op = { t: 'C' };
const D = (monto = PRECIO): Op => ({ t: 'D', monto });
const I: Op = { t: 'I' };
const P: Op = { t: 'P' };
const Q: Op = { t: 'Q' };
const M: Op = { t: 'M' };
const R: Op = { t: 'R' };

const CON_ORDEN: [number, Op[], Final][] = [
  [1, [A, X, D(), C], [0, 3000, 'DEVUELTA']],
  [2, [A, X, C, D()], [0, 3000, 'DEVUELTA']],
  [3, [A, X, C, { t: 'P', monto: 3000 }], [0, 3000, 'DEVUELTA']],
  [4, [A, X, D(), C, P], [0, 3000, 'DEVUELTA']],
  [5, [A, X, D(), C, D()], [0, 3000, 'DEVUELTA']],
  [6, [A, X, D(), I, C, I], [0, 3000, 'DEVUELTA']],
  [7, [A, X, D(1000), C], [2000, 1000, 'POR_DEVOLVER']],
  [8, [A, X, D(1000), C, D(2000)], [0, 3000, 'DEVUELTA']],
  [9, [A, X, D(1000), C, P], [0, 3000, 'DEVUELTA']],
  [10, [A, X, C, D(1000), { t: 'P', monto: 2000 }], [0, 3000, 'DEVUELTA']],
  [11, [A, X, C, { t: 'P', pendiente: true }, D()], [3000, 0, 'POR_DEVOLVER']],
  [12, [A, M, C, D()], [0, 3000, 'DEVUELTA']],
  [13, [A, C, D()], [0, 3000, 'DEVUELTA']],
  [14, [A, R, D()], [0, 0, 'REGISTRADA']],
  [15, [A, X, Q, C], [0, 3000, 'DEVUELTA']],
  [16, [{ t: 'A', monto: null }, X, Q, C], [3000, 0, 'POR_DEVOLVER']],
  [17, [A, X, D(), { t: 'C', monto: 3150 }], [150, 3000, 'POR_DEVOLVER']],
  [18, [X, C, A, D()], [0, 3000, 'DEVUELTA']],
];

const SIN_ORDEN: [number, Op[], Final][] = [
  [19, [A, D()], [0, 3000, 'DEVUELTA']],
  [20, [A, D(), I], [0, 3000, 'DEVUELTA']],
  [21, [A, D(1000)], [2000, 1000, 'POR_DEVOLVER']],
  [22, [A, D(1000), D(2000)], [0, 3000, 'DEVUELTA']],
  [23, [A, M, D()], [0, 3000, 'DEVUELTA']],
  [24, [A, Q], [0, 3000, 'DEVUELTA']],
  [25, [D(), A, R], [0, 3000, 'DEVUELTA']],
  [26, [{ t: 'M', sinCobro: true }], [0, 0, 'ANULADA']],
  [27, [{ t: 'M', sinCobro: true }, D()], [0, 3000, 'DEVUELTA']],
  [28, [{ t: 'M', sinCobro: true }, D(), C], [0, 3000, 'DEVUELTA']],
];

const TODOS = [
  ...CON_ORDEN.map(([n, ops, final]) => ({ n, ops, final, conOrden: true })),
  ...SIN_ORDEN.map(([n, ops, final]) => ({ n, ops, final, conOrden: false })),
];

/** Con todos los cobros llegados: nunca sale más de lo que entró, y lo que falta es la resta. */
function propiedad(s: ReturnType<typeof servidor>, ruta: string) {
  s.aplicar(C);
  const c = s.cuenta();
  const orden = s.orden;
  if (!orden?.payment) return;
  const reembolsos = orden.refunds.filter((r) => !esBonificacion(r));
  const salio =
    reembolsos.reduce((t, r) => t + enCentavos(r.amount), 0) +
    s.devoluciones
      .filter((d) => !d.refundId)
      .reduce((t, d) => t + enCentavos(d.monto ?? 0), 0);
  const entro = enCentavos(orden.payment.amount);
  expect([ruta, salio <= entro]).toEqual([ruta, true]);
  const debe = c.porDevolver ?? 0;
  expect([ruta, debe]).toEqual([ruta, c.sinBoletos ? Math.max(0, entro - c.devuelto) : 0]);
}

function* permutaciones<T>(lista: T[]): Generator<T[]> {
  if (lista.length <= 1) {
    yield lista;
    return;
  }
  for (let i = 0; i < lista.length; i++) {
    const resto = [...lista.slice(0, i), ...lista.slice(i + 1)];
    for (const cola of permutaciones(resto)) yield [lista[i], ...cola];
  }
}

const ruta = (conOrden: boolean, ops: Op[]) =>
  `${conOrden ? 'con' : 'sin'} orden: ${ops
    .map((o) => ('monto' in o ? `${o.t}${o.monto}` : o.t))
    .join(' ')}`;

describe('la cuenta del dinero de una venta', () => {
  it.each(TODOS)('caso $n', ({ ops, final, conOrden }) => {
    expect(caso(ops, conOrden).final).toEqual(final);
  });

  it('el grave: un cobro que llega después de devolver no se debe otra vez', () => {
    const { s, respuestas } = caso([A, X, D(), C, D()], true);
    expect(respuestas.slice(-1)).toEqual(['NADA']);
    expect(s.orden!.refunds).toHaveLength(1);
    expect(s.orden!.status).toBe('CANCELLED');
  });

  it('el mismo devolucionId con otro monto u otro origen se rechaza; igual, no asienta', () => {
    const s = servidor(false);
    s.aplicar(A);
    expect(s.aplicar({ t: 'D', monto: 1000, llave: 'x' })).toBe('ASENTADA');
    expect(s.aplicar({ t: 'D', monto: 1000, llave: 'x' })).toBe('REPETIDA');
    expect(s.aplicar({ t: 'D', monto: 500, llave: 'x' })).toBe('DISTINTA');
    const previas = s.devoluciones;
    expect(
      decidirDevolucion(s.cuenta(), previas, { llave: 'x', delCajon: false, forma: 'CARD' }).tipo
    ).toBe('DISTINTA');
    expect(previas).toHaveLength(1);
  });

  it('lo devuelto por registrar no se vuelve a pedir, no cierra la orden ni se refleja como reembolso', () => {
    const devoluciones: DevolucionAsentada[] = [
      { llave: 'a', monto: 500, delCajon: 500, porRegistrar: true },
    ];
    const orden = {
      status: 'PENDING_REFUND',
      totalAmount: 500,
      payment: { amount: 500, status: 'COMPLETED' },
      refunds: [],
    };
    const cuenta = cuentaDeVenta({ orden, venta: { monto: 500, cerradaEn: new Date() }, devoluciones });
    expect([cuenta.porDevolver, cuenta.porRegistrar, cuenta.devuelto]).toEqual([0, 50_000, 50_000]);
    expect(estadoDeVenta(cuenta, orden, null, devoluciones)).toBe('POR_DEVOLVER');
    expect(espejosPendientes(orden, devoluciones)).toEqual([]);
    expect(tocaCerrarOrden(orden, cuenta)).toBe(false);
    expect(porReembolsar(cuenta)).toBe(0);
  });

  it('el espejo asienta hasta lo cobrado: parte la devolución que no cabe y el resto queda pendiente', () => {
    const orden = {
      status: 'CANCELLED',
      totalAmount: 3000,
      payment: { amount: 2500, status: 'COMPLETED' },
      refunds: [] as ReembolsoDeDinero[],
    };
    const devoluciones: DevolucionAsentada[] = [{ monto: 1000 }, { monto: 2000 }];
    expect(espejosPendientes(orden, devoluciones).map((e) => e.monto)).toEqual([100_000, 150_000]);
    // Ya asentados: nada más cabe y lo que salió sigue contando.
    orden.refunds = [
      { amount: 1000, status: 'COMPLETED' },
      { amount: 1500, status: 'COMPLETED' },
    ];
    const despues = [
      { monto: 1000, espejado: 1000, refundId: 'r1' },
      { monto: 2000, espejado: 1500, refundId: 'r2' },
    ];
    expect(espejosPendientes(orden, despues)).toEqual([]);
    const cuenta = cuentaDeVenta({ orden, devoluciones: despues });
    expect([cuenta.devuelto, cuenta.porDevolver]).toEqual([300_000, 0]);
  });

  it('de un cambio de boletos deshecho no queda tope para devolver el total de la venta nueva', () => {
    const orden = { status: 'CANCELLED', totalAmount: 500, posOps: { exchangeOf: 'x' } };
    const cuenta = cuentaDeVenta({ orden });
    expect([cuenta.porDevolver, cuenta.disponible]).toEqual([0, 0]);
  });

  it('delCajon: en efectivo se supone; con tarjeta o mixta hay que decirlo', () => {
    const c = cuentaDeVenta({ venta: { monto: 100 } });
    const pide = (forma: 'CASH' | 'CARD' | 'MIXED', delCajon?: boolean) =>
      decidirDevolucion(c, [], { llave: 'k', forma, delCajon });
    expect(pide('CASH')).toEqual({ tipo: 'ASENTAR', monto: 10000, delCajon: 10000 });
    expect(pide('CARD').tipo).toBe('FALTA_DEL_CAJON');
    expect(pide('MIXED').tipo).toBe('FALTA_DEL_CAJON');
    expect(pide('CARD', false)).toEqual({ tipo: 'ASENTAR', monto: 10000, delCajon: 0 });
    expect(pide('CARD', true)).toEqual({ tipo: 'ASENTAR', monto: 10000, delCajon: 10000 });
  });

  it('la bonificación por cancelar el evento no es devolver ni bloquea', () => {
    const c = cuentaDeVenta({
      orden: {
        status: 'PENDING_REFUND',
        totalAmount: 100,
        payment: { amount: 100 },
        refunds: [{ amount: 20, status: 'PENDING', notes: 'BONIFICACIÓN LFPC art. 92 Bis' }],
      },
    });
    expect([c.porDevolver, c.enCurso]).toEqual([10000, 0]);
  });

  it('las 28 secuencias en cualquier orden', () => {
    for (const { ops, conOrden } of TODOS) {
      for (const p of permutaciones(ops)) {
        propiedad(caso(p, conOrden).s, ruta(conOrden, p));
      }
    }
  });

  it('secuencias al azar con semilla fija', () => {
    let semilla = 20261226;
    const azar = (tope: number) => {
      semilla = (semilla * 48271) % 2147483647;
      return semilla % tope;
    };
    const posibles: Op[] = [
      A,
      { t: 'A', monto: null },
      R,
      X,
      C,
      M,
      { t: 'M', sinCobro: true },
      D(),
      D(1000),
      D(2000),
      { t: 'D' },
      I,
      P,
      { t: 'P', monto: 1000 },
      { t: 'P', pendiente: true },
      Q,
    ];
    for (let i = 0; i < 6000; i++) {
      const conOrden = azar(2) === 0;
      const ops = Array.from({ length: 1 + azar(8) }, () => posibles[azar(posibles.length)]);
      propiedad(caso(ops, conOrden).s, `${i} ${ruta(conOrden, ops)}`);
    }
  });
});

describe('el reparto de lo cobrado entre efectivo y tarjeta', () => {
  it('efectivo y tarjeta se saben por la forma; la mixta, solo si alguien dijo el efectivo', () => {
    expect(repartoDelCobro('CASH', 30000)).toEqual({ conocido: true, efectivo: 30000, tarjeta: 0 });
    expect(repartoDelCobro('CARD', 30000)).toEqual({ conocido: true, efectivo: 0, tarjeta: 30000 });
    expect(repartoDelCobro('MIXED', 30000, 0, 10000)).toEqual({
      conocido: true,
      efectivo: 10000,
      tarjeta: 20000,
    });
    for (const dicho of [[], [0], [30000], [40000]]) {
      expect(repartoDelCobro('MIXED', 30000, ...dicho).conocido).toBe(false);
    }
    expect(repartoDelCobro('MIXED', null, 10000).conocido).toBe(false);
    expect(repartoDelCobro('CASH', null)).toEqual({ conocido: true, efectivo: null, tarjeta: null });
  });

  const mixta = { efectivo: 10000, tarjeta: 20000 };
  const falta = (devoluciones: DevolucionAsentada[]) => {
    const cuenta = cuentaDeVenta({
      venta: { monto: 300, cerradaEn: new Date() },
      devoluciones,
    });
    const f = porDevolverPorForma(cuenta, mixta, devoluciones);
    expect((f.efectivo ?? 0) + (f.tarjeta ?? 0)).toBe(cuenta.porDevolver);
    return [f.efectivo, f.tarjeta];
  };

  it('lo que sale del cajón cubre el efectivo y lo demás la tarjeta', () => {
    expect(falta([])).toEqual([10000, 20000]);
    expect(falta([{ monto: 100, delCajon: 100 }])).toEqual([0, 20000]);
    expect(falta([{ monto: 200, delCajon: 0 }])).toEqual([10000, 0]);
    expect(falta([{ monto: 250, delCajon: 0 }])).toEqual([5000, 0]);
    expect(falta([{ monto: 200, delCajon: 200 }])).toEqual([0, 10000]);
    expect(falta([{ monto: 300, delCajon: 100 }])).toEqual([0, 0]);
  });

  it('sin reparto o sin monto no se supone nada', () => {
    const cuenta = cuentaDeVenta({ venta: { monto: 300, cerradaEn: new Date() } });
    expect(porDevolverPorForma(cuenta, { efectivo: null, tarjeta: null }, [])).toEqual({
      efectivo: null,
      tarjeta: null,
    });
  });
});

describe('el cajón: movimientos de efectivo, no turnos', () => {
  const venta = (turno: string, efectivo: number, vendida = false): VentaDelCajon => ({
    clave: 'v',
    turno,
    efectivo: efectivo * 100,
    vendida,
  });
  const salio = (sessionId: string, delCajon: number) => ({ sessionId, delCajon });
  const neto = (
    turno: string,
    ventas: VentaDelCajon[],
    devoluciones: { sessionId: string; delCajon: number }[]
  ) => {
    const c = efectivoDelTurno(turno, ventas, devoluciones);
    return (c.conBoletos + c.sinBoleto - c.devuelto) / 100;
  };

  it('a: cobrado sin boletos y devuelto en el mismo turno da cero', () => {
    expect(neto('T1', [venta('T1', 3000)], [salio('T1', 3000)])).toBe(0);
  });
  it('b: el cobro asentado tarde no mueve el cajón ni cuenta dos veces', () => {
    expect(neto('T1', [venta('T1', 3000), venta('T1', 3000)], [salio('T1', 3000)])).toBe(0);
  });
  it('c: registrada en otro turno, cuenta solo en el que la cobró', () => {
    const ventas = [venta('T1', 3000, true)];
    expect([neto('T1', ventas, []), neto('T2', ventas, [])]).toEqual([3000, 0]);
  });
  it('cobrado en un turno y devuelto en otro', () => {
    const ventas = [venta('T1', 3000)];
    const dev = [salio('T2', 3000)];
    expect([neto('T1', ventas, dev), neto('T2', ventas, dev)]).toEqual([3000, -3000]);
  });
  it('tarjeta devuelta en efectivo resta; a la tarjeta, no', () => {
    expect(neto('T1', [venta('T1', 0)], [salio('T1', 3000)])).toBe(-3000);
    expect(neto('T1', [venta('T1', 0)], [salio('T1', 0)])).toBe(0);
  });
});
