// Venta por día (`GET /admin/reports/sales-daily`) preparada para la gráfica de Reportes.
// Todo en centavos enteros: la suma de las barras es exactamente el total de arriba. Módulo puro y sin imports
// (el formato de dinero y fechas lo pone quien pinta), para probarlo con `node --test`.

export type PuntoDia = { date: string; orders: number; amount: string; net: string };

export type VentaPorDia = {
  timezone: string;
  from: string;
  to: string;
  days: number;
  series: PuntoDia[];
  totals: { orders: number; amount: string; commission: string; refunds: string; net: string };
};

export type Barra = {
  fecha: string;
  ordenes: number;
  /** Bruto del día, en centavos. */
  monto: number;
  /** Después de comisión y reembolsos, en centavos. */
  neto: number;
  /** El día de hoy: todavía en curso, no se compara con los completos. */
  esHoy: boolean;
  esMejor: boolean;
  /** 0 a 1 respecto del techo del eje. */
  alto: number;
};

export type Barras = {
  barras: Barra[];
  /** Techo del eje en centavos. */
  techo: number;
  mejor: Barra | null;
  total: number;
  ordenes: number;
  diasConVenta: number;
};

const cent = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Valida la forma de la respuesta; si no cuadra devuelve `null` y la pantalla cae a la tabla por canal. */
export function leerVentaPorDia(raw: unknown): VentaPorDia | null {
  if (!esObjeto(raw) || !Array.isArray(raw.series) || !esObjeto(raw.totals)) return null;
  const series: PuntoDia[] = [];
  for (const p of raw.series) {
    if (!esObjeto(p) || typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date))
      return null;
    series.push({
      date: p.date,
      orders: typeof p.orders === 'number' && Number.isFinite(p.orders) ? p.orders : 0,
      amount: String(p.amount ?? '0'),
      net: String(p.net ?? p.amount ?? '0'),
    });
  }
  const t = raw.totals;
  return {
    timezone: typeof raw.timezone === 'string' ? raw.timezone : 'America/Mexico_City',
    from: typeof raw.from === 'string' ? raw.from : (series[0]?.date ?? ''),
    to: typeof raw.to === 'string' ? raw.to : (series[series.length - 1]?.date ?? ''),
    days: typeof raw.days === 'number' ? raw.days : series.length,
    series,
    totals: {
      orders: typeof t.orders === 'number' ? t.orders : 0,
      amount: String(t.amount ?? '0'),
      commission: String(t.commission ?? '0'),
      refunds: String(t.refunds ?? '0'),
      net: String(t.net ?? '0'),
    },
  };
}

/** Escala «bonita» del eje en centavos: 1, 2, 2.5, 5 × 10^n que cubre el máximo. */
export function techoCentavos(maximo: number): number {
  if (!(maximo > 0)) return 100;
  const exp = Math.floor(Math.log10(maximo));
  const base = 10 ** exp;
  for (const k of [1, 2, 2.5, 5, 10]) if (maximo <= k * base) return Math.round(k * base);
  return Math.round(10 * base);
}

/**
 * Barras del periodo. El mejor día se busca entre los días completos; el de hoy (en curso) solo compite si es el
 * único con venta, y nunca se pinta como «mejor» si ya hay otro día con venta.
 */
export function prepararBarras(v: VentaPorDia, hoy: string): Barras {
  const base = v.series.map((p) => ({
    fecha: p.date,
    ordenes: p.orders,
    monto: cent(p.amount),
    neto: cent(p.net),
    esHoy: p.date === hoy,
  }));
  const maximo = base.reduce((m, b) => Math.max(m, b.monto), 0);
  const techo = techoCentavos(maximo);
  const completos = base.filter((b) => !b.esHoy && b.monto > 0);
  const candidatos = completos.length > 0 ? completos : base.filter((b) => b.monto > 0);
  let mejorFecha: string | null = null;
  let mejorMonto = 0;
  for (const b of candidatos) {
    if (b.monto >= mejorMonto) {
      mejorMonto = b.monto;
      mejorFecha = b.fecha;
    }
  }
  const barras: Barra[] = base.map((b) => ({
    ...b,
    esMejor: b.fecha === mejorFecha,
    alto: techo > 0 ? Math.min(1, b.monto / techo) : 0,
  }));
  return {
    barras,
    techo,
    mejor: barras.find((b) => b.esMejor) ?? null,
    total: base.reduce((s, b) => s + b.monto, 0),
    ordenes: base.reduce((s, b) => s + b.ordenes, 0),
    diasConVenta: base.filter((b) => b.monto > 0 || b.ordenes > 0).length,
  };
}

/** Venta de una ventana de días: bruto en centavos y número de órdenes. */
export type VentaDeVentana = { centavos: number; ordenes: number };

/**
 * La venta de una ventana de días, UNA sola cuenta para todas las pantallas (la cifra grande de Reportes y la
 * «Venta de 30 días» de Órdenes): sale del corte por día si llegó (su `totals` es la suma de los días) y, si no, de
 * sumar el corte por canal (`total` en centavos). En el API las dos fuentes valen lo mismo para la misma ventana
 * (`admin.service.sales-daily.db.spec.ts`); aquí se garantiza que las pantallas no tengan cada una su fórmula.
 */
export function ventaDeVentana(
  diaria: VentaPorDia | null,
  canales: readonly { total: number; orders: number }[] | null
): VentaDeVentana | null {
  if (diaria) return { centavos: cent(diaria.totals.amount), ordenes: diaria.totals.orders };
  if (canales) {
    return {
      centavos: canales.reduce((s, c) => s + c.total, 0),
      ordenes: canales.reduce((s, c) => s + c.orders, 0),
    };
  }
  return null;
}

/** Qué marcas del eje horizontal se escriben: pocas, parejas y sin encimarse. */
export function indicesDeEje(n: number, maximoMarcas: number): number[] {
  if (n <= 0) return [];
  if (n <= maximoMarcas) return Array.from({ length: n }, (_, i) => i);
  const paso = Math.ceil((n - 1) / (maximoMarcas - 1));
  const out: number[] = [];
  for (let i = 0; i < n; i += paso) out.push(i);
  if (out[out.length - 1] !== n - 1) {
    // La última marca (hoy) siempre se escribe; si queda pegada a la anterior, esta se quita.
    if (n - 1 - out[out.length - 1]! < paso / 2) out.pop();
    out.push(n - 1);
  }
  return out;
}
