// Vista avanzada de Clientes (/crm/avanzado): la MISMA definición que /crm. Las cifras y el segmento y riesgo de cada
// cliente los decide el API (`admin/customers/*`); aquí solo se acomodan a esta pantalla y se puntúa el «valor del
// cliente» (RFM) para ordenarlo. Antes se calculaba en el navegador sobre las últimas 200 órdenes y daba otras cifras
// (190 clientes contra 387). Módulo puro (sin React) para probarlo con `node --test`.
import type { AiCustomerSegmentRow } from '@boletera/shared';
import { SEGMENT_DESCRIPTION, SEGMENT_LABEL, SEGMENT_TONE } from '../_lib/labels.ts';
import type {
  CrmCustomerRow,
  CrmKpis,
  CrmSegmentCard,
  CustomerSegment,
  RfmScores,
} from '../_lib/types';
import {
  leerCartera,
  type Cartera,
  type ClaveSegmento,
  type Cliente,
  type ResumenClientes,
} from './clientes.ts';

/** El API entrega la cartera en páginas de 100; más allá de este tope se avisa en pantalla. */
export const POR_PAGINA = 100;
export const MAX_PAGINAS = 10;

const SEGMENTO: Record<ClaveSegmento, CustomerSegment> = {
  vip: 'vip',
  repeat: 'recurrent',
  new: 'new',
  lapsing: 'at_risk',
  inactive: 'inactive',
};
const CLAVES: readonly ClaveSegmento[] = ['vip', 'repeat', 'new', 'lapsing', 'inactive'];

/** Junta las páginas de `GET admin/customers` (sin repetir correos si entra una venta entre una y otra). */
export async function cargarCartera(pedir: (pagina: number) => Promise<unknown>): Promise<Cartera> {
  const porCorreo = new Map<string, Cliente>();
  let total = 0;
  let hayMas = true;
  for (let pagina = 1; hayMas && pagina <= MAX_PAGINAS; pagina += 1) {
    const leida = leerCartera(await pedir(pagina));
    if (!leida) throw new Error('La cartera de clientes llegó incompleta.');
    for (const fila of leida.filas) porCorreo.set(fila.email, fila);
    total = leida.total;
    hayMas = leida.hayMas;
  }
  return { filas: [...porCorreo.values()], total, hayMas };
}

export function kpisDeResumen(r: ResumenClientes): CrmKpis {
  return {
    customers: r.clientes,
    active: r.activos,
    avgLtv: r.gastoPromedio,
    retention: r.vuelven / 100,
    spend: r.gasto,
    frequent: r.frecuentes,
    churnHigh: r.podrianNoVolver,
  };
}

export function segmentosDeResumen(r: ResumenClientes): CrmSegmentCard[] {
  return CLAVES.map((clave) => {
    const id = SEGMENTO[clave];
    const dato = r.segmentos.find((s) => s.clave === clave);
    return {
      id,
      label: SEGMENT_LABEL[id],
      description: SEGMENT_DESCRIPTION[id],
      count: dato?.cantidad ?? 0,
      spend: dato?.monto ?? 0,
      tone: SEGMENT_TONE[id],
    };
  });
}

function puntosPorRecencia(dias: number): number {
  if (dias <= 30) return 5;
  if (dias <= 60) return 4;
  if (dias <= 90) return 3;
  if (dias <= 180) return 2;
  return 1;
}

function puntos(valor: number, cortes: readonly number[]): number {
  let score = 1;
  for (const corte of cortes) {
    if (valor >= corte) score += 1;
    else break;
  }
  return Math.min(5, score);
}

function quintiles(valores: readonly number[]): number[] {
  const orden = valores.filter((v) => v > 0).sort((a, b) => a - b);
  if (orden.length === 0) return [1, 2, 3, 4];
  return [0.2, 0.4, 0.6, 0.8].map((p) => orden[Math.floor(p * (orden.length - 1))] ?? 0);
}

export function filasDeCartera(
  clientes: readonly Cliente[],
  ai: ReadonlyMap<string, AiCustomerSegmentRow> = new Map(),
  ahora: number = Date.now()
): CrmCustomerRow[] {
  const cortesGasto = quintiles(clientes.map((c) => c.gasto));
  const cortesOrdenes = quintiles(clientes.map((c) => c.ordenes));

  return clientes
    .map((c) => {
      const dias = Math.max(0, Math.floor((ahora - new Date(c.ultima).getTime()) / 86_400_000));
      const rfm: RfmScores = {
        recency: puntosPorRecencia(dias),
        frequency: puntos(c.ordenes, cortesOrdenes),
        monetary: puntos(c.gasto, cortesGasto),
      };
      const id = c.email.toLowerCase();
      const delAsistente = ai.get(id);
      const canales = [...c.canales].sort((a, b) => a.localeCompare(b, 'es-MX'));
      return {
        id,
        name: c.nombre,
        email: c.email,
        ordersCount: c.ordenes,
        completedOrders: c.ordenes,
        totalSpend: c.gasto,
        currency: 'MXN',
        lastOrderAt: c.ultima,
        firstOrderAt: c.primera,
        recencyDays: dias,
        channels: canales.join(', ') || '—',
        channelList: canales,
        topEvent: '',
        segment: SEGMENTO[c.segmento],
        rfm,
        rfmScore: (rfm.recency + rfm.frequency + rfm.monetary) / 3,
        churnRisk: c.riesgo === 'high' ? 1 : c.riesgo === 'medium' ? 0.5 : 0,
        churnBand: c.riesgo ?? 'low',
        aiSegment: delAsistente?.segment ?? null,
        aiChurnProbability: delAsistente?.churnProbability ?? null,
      } satisfies CrmCustomerRow;
    })
    .sort((a, b) => b.totalSpend - a.totalSpend || b.ordersCount - a.ordersCount);
}

export function frequentBuyers(customers: readonly CrmCustomerRow[], limit = 8): CrmCustomerRow[] {
  return [...customers]
    .filter((row) => row.completedOrders >= 2)
    .sort((a, b) => b.completedOrders - a.completedOrders || b.totalSpend - a.totalSpend)
    .slice(0, limit);
}

/** Quienes el API marca como «podrían no volver», los de riesgo alto primero. */
export function churnRiskCustomers(
  customers: readonly CrmCustomerRow[],
  limit = 8
): CrmCustomerRow[] {
  return [...customers]
    .filter((row) => row.churnBand !== 'low')
    .sort((a, b) => b.churnRisk - a.churnRisk || b.totalSpend - a.totalSpend)
    .slice(0, limit);
}

export function indexAiByEmail(
  rows: readonly AiCustomerSegmentRow[] | undefined
): Map<string, AiCustomerSegmentRow> {
  const map = new Map<string, AiCustomerSegmentRow>();
  for (const row of rows ?? []) {
    const email = row.email?.trim().toLowerCase();
    if (email) map.set(email, row);
  }
  return map;
}
